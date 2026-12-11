// Package imagemeta removes privacy-sensitive metadata (EXIF GPS, camera
// serial, XMP, IPTC, text chunks) from JPEG, PNG and WebP files without
// re-encoding the pixels. JPEG orientation is kept so photos don't rotate.
package imagemeta

import (
	"bytes"
	"encoding/binary"
	"errors"
)

var ErrUnsupported = errors.New("unsupported or corrupt image")

// Format is the detected container.
type Format string

const (
	JPEG Format = "jpeg"
	PNG  Format = "png"
	WebP Format = "webp"
)

// Detect sniffs the format from magic bytes ("" if unknown).
func Detect(b []byte) Format {
	switch {
	case len(b) >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF:
		return JPEG
	case len(b) >= 8 && bytes.Equal(b[:8], pngSig):
		return PNG
	case len(b) >= 12 && string(b[0:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		return WebP
	}
	return ""
}

// Strip returns the image without metadata and whether anything changed.
func Strip(b []byte) ([]byte, bool, error) {
	switch Detect(b) {
	case JPEG:
		return stripJPEG(b)
	case PNG:
		return stripPNG(b)
	case WebP:
		return stripWebP(b)
	}
	return nil, false, ErrUnsupported
}

// ---------------------------------------------------------------- JPEG

// keepJPEGApp: APP0 (JFIF), APP2 (ICC colour profile), APP14 (Adobe colour
// transform) are needed to show colours right. Every other APPn and COM is
// metadata and is dropped.
func keepJPEGApp(marker byte) bool {
	return marker == 0xE0 || marker == 0xE2 || marker == 0xEE
}

func stripJPEG(b []byte) ([]byte, bool, error) {
	out := make([]byte, 0, len(b))
	out = append(out, 0xFF, 0xD8)
	i := 2
	changed := false
	orientationWritten := false
	for {
		if i+4 > len(b) || b[i] != 0xFF {
			return nil, false, ErrUnsupported
		}
		// Fill bytes (0xFF 0xFF ...) are allowed before a marker.
		for i+1 < len(b) && b[i+1] == 0xFF {
			i++
		}
		if i+4 > len(b) {
			return nil, false, ErrUnsupported
		}
		marker := b[i+1]
		if marker == 0xDA || marker == 0xD9 { // start of scan / end: copy the rest
			out = append(out, b[i:]...)
			return out, changed, nil
		}
		if (marker >= 0xD0 && marker <= 0xD7) || marker == 0x01 {
			out = append(out, b[i:i+2]...)
			i += 2
			continue
		}
		segLen := int(binary.BigEndian.Uint16(b[i+2 : i+4]))
		if segLen < 2 || i+2+segLen > len(b) {
			return nil, false, ErrUnsupported
		}
		seg := b[i : i+2+segLen]
		payload := seg[4:]
		isMeta := (marker >= 0xE1 && marker <= 0xEF && !keepJPEGApp(marker)) || marker == 0xFE
		if !isMeta {
			out = append(out, seg...)
		} else {
			changed = true
			if marker == 0xE1 && !orientationWritten {
				if o := exifOrientation(payload); o >= 2 && o <= 8 {
					out = append(out, minimalExif(o)...)
					orientationWritten = true
				}
			}
		}
		i += 2 + segLen
	}
}

// exifOrientation reads tag 0x0112 from IFD0 of an APP1 "Exif" payload.
func exifOrientation(p []byte) uint16 {
	if len(p) < 14 || string(p[:6]) != "Exif\x00\x00" {
		return 0
	}
	t := p[6:]
	var bo binary.ByteOrder
	switch string(t[:2]) {
	case "II":
		bo = binary.LittleEndian
	case "MM":
		bo = binary.BigEndian
	default:
		return 0
	}
	off := int(bo.Uint32(t[4:8]))
	if off < 8 || off+2 > len(t) {
		return 0
	}
	n := int(bo.Uint16(t[off : off+2]))
	for k := 0; k < n; k++ {
		e := off + 2 + k*12
		if e+12 > len(t) {
			return 0
		}
		if bo.Uint16(t[e:e+2]) == 0x0112 && bo.Uint16(t[e+2:e+4]) == 3 {
			return bo.Uint16(t[e+8 : e+10])
		}
	}
	return 0
}

// minimalExif is an APP1 segment holding only the Orientation tag.
func minimalExif(o uint16) []byte {
	seg := []byte{
		0xFF, 0xE1, 0x00, 0x22, // marker + length 34
		'E', 'x', 'i', 'f', 0, 0,
		'M', 'M', 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08, // TIFF header, IFD0 at 8
		0x00, 0x01, // 1 entry
		0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, // Orientation, SHORT, count 1
		byte(o >> 8), byte(o), 0x00, 0x00, // value
		0x00, 0x00, 0x00, 0x00, // no next IFD
	}
	return seg
}

// ----------------------------------------------------------------- PNG

var pngSig = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'}

var pngMetaChunks = map[string]bool{
	"eXIf": true, "tEXt": true, "zTXt": true, "iTXt": true, "tIME": true,
}

func stripPNG(b []byte) ([]byte, bool, error) {
	out := make([]byte, 0, len(b))
	out = append(out, pngSig...)
	i := 8
	changed := false
	for i < len(b) {
		if i+12 > len(b) {
			return nil, false, ErrUnsupported
		}
		n := int(binary.BigEndian.Uint32(b[i : i+4]))
		if n < 0 || i+12+n > len(b) {
			return nil, false, ErrUnsupported
		}
		typ := string(b[i+4 : i+8])
		chunk := b[i : i+12+n]
		if pngMetaChunks[typ] {
			changed = true
		} else {
			out = append(out, chunk...)
		}
		i += 12 + n
		if typ == "IEND" {
			break
		}
	}
	return out, changed, nil
}

// ---------------------------------------------------------------- WebP

func stripWebP(b []byte) ([]byte, bool, error) {
	if len(b) < 12 {
		return nil, false, ErrUnsupported
	}
	riffEnd := 8 + int(binary.LittleEndian.Uint32(b[4:8]))
	if riffEnd > len(b) || riffEnd < 12 {
		return nil, false, ErrUnsupported
	}
	body := make([]byte, 0, riffEnd)
	body = append(body, 'W', 'E', 'B', 'P')
	changed := false
	vp8xAt := -1
	i := 12
	for i < riffEnd {
		if i+8 > riffEnd {
			return nil, false, ErrUnsupported
		}
		fourcc := string(b[i : i+4])
		n := int(binary.LittleEndian.Uint32(b[i+4 : i+8]))
		padded := n + n&1
		if n < 0 || i+8+padded > riffEnd {
			return nil, false, ErrUnsupported
		}
		switch fourcc {
		case "EXIF", "XMP ":
			changed = true
		default:
			if fourcc == "VP8X" {
				vp8xAt = len(body)
			}
			body = append(body, b[i:i+8+padded]...)
		}
		i += 8 + padded
	}
	if changed && vp8xAt >= 0 && vp8xAt+8 < len(body) {
		body[vp8xAt+8] &^= 0x08 | 0x04 // clear EXIF + XMP flags
	}
	if !changed {
		return b, false, nil
	}
	out := make([]byte, 0, 8+len(body))
	out = append(out, 'R', 'I', 'F', 'F', 0, 0, 0, 0)
	binary.LittleEndian.PutUint32(out[4:8], uint32(len(body)))
	out = append(out, body...)
	return out, true, nil
}
