package r2storage

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"

	"serving/app/pkg/imagemeta"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

// MaxImageBytes caps photos (avatar, story, chat image).
const MaxImageBytes = 10 << 20

var (
	ErrImageTooLarge    = errors.New("image too large")
	ErrUnsupportedImage = errors.New("unsupported image")
)

var formatContentType = map[imagemeta.Format]string{
	imagemeta.JPEG: "image/jpeg",
	imagemeta.PNG:  "image/png",
	imagemeta.WebP: "image/webp",
}

// SanitizeImage downloads an uploaded photo, removes its metadata (GPS
// location, camera details, XMP, text chunks) and writes it back when
// anything was removed. Uploads go straight from the phone to R2, so this
// is the one place that guarantees no photo reaches another user with its
// location inside. Call it before the key is shown to anyone.
//
// Missing objects return ErrObjectNotFound; files over MaxImageBytes
// ErrImageTooLarge; anything that isn't a JPEG/PNG/WebP ErrUnsupportedImage.
func (c *Client) SanitizeImage(ctx context.Context, key string) error {
	if err := ValidateMediaKey(key); err != nil {
		return err
	}
	bucket := c.bucketFor(key)
	obj, err := c.s3.GetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		if isNotFound(err) {
			return ErrObjectNotFound
		}
		return fmt.Errorf("get object: %w", err)
	}
	defer obj.Body.Close()
	if obj.ContentLength != nil && *obj.ContentLength > MaxImageBytes {
		return ErrImageTooLarge
	}
	data, err := io.ReadAll(io.LimitReader(obj.Body, MaxImageBytes+1))
	if err != nil {
		return fmt.Errorf("read object: %w", err)
	}
	if len(data) > MaxImageBytes {
		return ErrImageTooLarge
	}
	clean, changed, err := imagemeta.Strip(data)
	if err != nil {
		return ErrUnsupportedImage
	}
	if !changed {
		return nil
	}
	_, err = c.s3.PutObject(ctx, &s3.PutObjectInput{
		Bucket:        aws.String(bucket),
		Key:           aws.String(key),
		Body:          bytes.NewReader(clean),
		ContentLength: aws.Int64(int64(len(clean))),
		ContentType:   aws.String(formatContentType[imagemeta.Detect(clean)]),
	})
	if err != nil {
		return fmt.Errorf("put sanitized object: %w", err)
	}
	return nil
}
