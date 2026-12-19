package r2storage

import (
	"context"
	"fmt"
	"strings"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"

	"lib/stdid"
)

// ChatRef is one chat of an account being deleted and the other member.
type ChatRef struct {
	ChatID    stdid.UUID
	PartnerID stdid.UUID
}

// AccountMediaPrefixes lists every R2 folder that holds media belonging to
// accountID or living only inside its chats:
//   - avatars/<id>/, status/<id>/, chat/<id>/ — everything they uploaded;
//   - chat/<partner>/<chatId>/ — what partners sent into those chats, which
//     becomes unreachable once the chats are deleted with the account.
func AccountMediaPrefixes(accountID stdid.UUID, chats []ChatRef) []string {
	id := accountID.String()
	out := []string{
		fmt.Sprintf("%s/%s/", ScopeAvatar, id),
		fmt.Sprintf("%s/%s/", ScopeStatus, id),
		fmt.Sprintf("%s/%s/", ScopeChat, id),
	}
	for _, c := range chats {
		if c.PartnerID.IsZero() || c.ChatID.IsZero() || c.PartnerID == accountID {
			continue
		}
		out = append(out, ChatKeyPrefix(c.PartnerID, c.ChatID.String()))
	}
	return out
}

// deleteBatch is the most keys one DeleteObjects call accepts.
const deleteBatch = 1000

// DeletePrefix removes every object under prefix (which must look like
// "<scope>/<uuid>/…") and returns how many were deleted.
func (c *Client) DeletePrefix(ctx context.Context, prefix string) (int, error) {
	scope, _, _, ok := ParseOwnedKey(prefix + "x")
	if !ok || !strings.HasSuffix(prefix, "/") ||
		(scope != ScopeAvatar && scope != ScopeStatus && scope != ScopeChat) {
		return 0, fmt.Errorf("%w: unsafe prefix %q", ErrInvalidMediaKey, prefix)
	}
	bucket := c.bucketFor(prefix)
	pages := s3.NewListObjectsV2Paginator(c.s3, &s3.ListObjectsV2Input{
		Bucket: aws.String(bucket),
		Prefix: aws.String(prefix),
	})
	deleted := 0
	for pages.HasMorePages() {
		page, err := pages.NextPage(ctx)
		if err != nil {
			return deleted, fmt.Errorf("list %s: %w", prefix, err)
		}
		ids := make([]types.ObjectIdentifier, 0, len(page.Contents))
		for _, obj := range page.Contents {
			if obj.Key != nil {
				ids = append(ids, types.ObjectIdentifier{Key: obj.Key})
			}
		}
		for start := 0; start < len(ids); start += deleteBatch {
			end := min(start+deleteBatch, len(ids))
			out, err := c.s3.DeleteObjects(ctx, &s3.DeleteObjectsInput{
				Bucket: aws.String(bucket),
				Delete: &types.Delete{Objects: ids[start:end], Quiet: aws.Bool(true)},
			})
			if err != nil {
				return deleted, fmt.Errorf("delete %s: %w", prefix, err)
			}
			if len(out.Errors) > 0 {
				e := out.Errors[0]
				return deleted, fmt.Errorf("delete %s: %d object(s) failed, first %s: %s",
					prefix, len(out.Errors), aws.ToString(e.Key), aws.ToString(e.Message))
			}
			deleted += end - start
		}
	}
	return deleted, nil
}

// PurgeAccountMedia deletes everything AccountMediaPrefixes names. It stops
// at the first failure so the caller can keep the account and let the user
// retry; already-deleted folders are simply empty next time.
func (c *Client) PurgeAccountMedia(ctx context.Context, accountID stdid.UUID, chats []ChatRef) (int, error) {
	total := 0
	for _, p := range AccountMediaPrefixes(accountID, chats) {
		n, err := c.DeletePrefix(ctx, p)
		total += n
		if err != nil {
			return total, err
		}
	}
	return total, nil
}
