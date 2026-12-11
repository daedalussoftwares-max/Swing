package imagemeta

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"testing"
)

func testImage() image.Image {
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	for x := 0; x < 8; x++ {
		img.Set(x, x, color.RGBA{255, 0, 0, 255})
	}
	return img
}

// exifWithGPS builds an APP1 Exif segment: IFD0 with Orientation and a
// GPS IFD pointer, followed by a fake GPS payload string.
func exifWithGPS(orientation uint16) []byte {
	var t bytes.Buffer
	t.WriteString("II*\x00")
	_ = binary.Write(&t, binary.LittleEndian, uint32(8))
	_ = binary.Write(&t, binary.LittleEndian, uint16(2))
	// Orientation
	_ = binary.Write(&t, binary.LittleEndian, []uint16{0x0112, 3})
	_ = binary.Write(&t, binary.LittleEndian, uint32(1))
	_ = binary.Write(&t, binary.LittleEndian, []uint16{orientation, 0})
	// GPS IFD pointer (value not followed; it's only there to look real)
	_ = binary.Write(&t, binary.LittleEndian, []uint16{0x8825, 4})
	_ = binary.Write(&t, binary.LittleEndian, uint32(1))
	_ = binary.Write(&t, binary.LittleEndian, uint32(38))
	_ = binary.Write(&t, binary.LittleEndian, uint32(0))
	t.WriteString("GPSSECRET 28.6139N 77.2090E")
	payload := append([]byte("Exif\x00\x00"), t.Bytes()...)
	seg := []byte{0xFF, 0xE1, 0, 0}
	binary.BigEndian.PutUint16(seg[2:], uint16(len(payload)+2))
	return append(seg, payload...)
}

func TestStripJPEGRemovesExifKeepsOrientation(t *testing.T) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, testImage(), nil); err != nil {
		t.Fatal(err)
	}
	src := buf.Bytes()
	// Insert APP1 + a COM segment right after SOI.
	com := []byte{0xFF, 0xFE, 0x00, 0x0C}
	com = append(com, []byte("phone-ser1")...)
	withMeta := append([]byte{0xFF, 0xD8}, exifWithGPS(6)...)
	withMeta = append(withMeta, com...)
	withMeta = append(withMeta, src[2:]...)

	out, changed, err := Strip(withMeta)
	if err != nil || !changed {
		t.Fatalf("Strip: changed=%v err=%v", changed, err)
	}
	if bytes.Contains(out, []byte("GPSSECRET")) || bytes.Contains(out, []byte("phone-ser1")) {
		t.Fatal("metadata survived")
	}
	if _, err := jpeg.Decode(bytes.NewReader(out)); err != nil {
		t.Fatalf("decode after strip: %v", err)
	}
	// Orientation must survive in the minimal APP1.
	i := bytes.Index(out, []byte("Exif\x00\x00"))
	if i < 0 || exifOrientation(out[i:]) != 6 {
		t.Fatal("orientation lost")
	}
	// Idempotent.
	again, changed2, err := Strip(out)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(again, out) {
		t.Fatal("second strip changed bytes")
	}
	_ = changed2
}

func TestStripJPEGNoMeta(t *testing.T) {
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, testImage(), nil)
	out, changed, err := Strip(buf.Bytes())
	if err != nil || changed || !bytes.Equal(out, buf.Bytes()) {
		t.Fatalf("clean jpeg modified: changed=%v err=%v", changed, err)
	}
}

func pngChunk(typ string, data []byte) []byte {
	c := make([]byte, 8, 12+len(data))
	binary.BigEndian.PutUint32(c[0:4], uint32(len(data)))
	copy(c[4:8], typ)
	c = append(c, data...)
	crc := crc32.ChecksumIEEE(c[4:])
	return binary.BigEndian.AppendUint32(c, crc)
}

func TestStripPNG(t *testing.T) {
	var buf bytes.Buffer
	_ = png.Encode(&buf, testImage())
	src := buf.Bytes()
	// Put tEXt + eXIf right after IHDR (8 sig + 25 IHDR).
	withMeta := append([]byte{}, src[:33]...)
	withMeta = append(withMeta, pngChunk("tEXt", []byte("Location\x00Delhi home"))...)
	withMeta = append(withMeta, pngChunk("eXIf", []byte("MM\x00*GPSSECRET"))...)
	withMeta = append(withMeta, src[33:]...)

	out, changed, err := Strip(withMeta)
	if err != nil || !changed {
		t.Fatalf("changed=%v err=%v", changed, err)
	}
	if bytes.Contains(out, []byte("Delhi home")) || bytes.Contains(out, []byte("GPSSECRET")) {
		t.Fatal("metadata survived")
	}
	if !bytes.Equal(out, src) {
		t.Fatal("expected original png back")
	}
	if _, err := png.Decode(bytes.NewReader(out)); err != nil {
		t.Fatal(err)
	}
}

func webpChunk(fourcc string, data []byte) []byte {
	c := append([]byte(fourcc), 0, 0, 0, 0)
	binary.LittleEndian.PutUint32(c[4:8], uint32(len(data)))
	c = append(c, data...)
	if len(data)%2 == 1 {
		c = append(c, 0)
	}
	return c
}

func TestStripWebP(t *testing.T) {
	vp8x := make([]byte, 10)
	vp8x[0] = 0x08 | 0x04 | 0x10 // EXIF + XMP + alpha
	body := []byte("WEBP")
	body = append(body, webpChunk("VP8X", vp8x)...)
	body = append(body, webpChunk("VP8L", []byte{0x2f, 1, 2, 3, 4})...)
	body = append(body, webpChunk("EXIF", []byte("GPSSECRET"))...)
	body = append(body, webpChunk("XMP ", []byte("<x>home</x>"))...)
	src := append([]byte("RIFF\x00\x00\x00\x00"), body...)
	binary.LittleEndian.PutUint32(src[4:8], uint32(len(body)))

	out, changed, err := Strip(src)
	if err != nil || !changed {
		t.Fatalf("changed=%v err=%v", changed, err)
	}
	if bytes.Contains(out, []byte("GPSSECRET")) || bytes.Contains(out, []byte("home")) {
		t.Fatal("metadata survived")
	}
	if got := int(binary.LittleEndian.Uint32(out[4:8])); got != len(out)-8 {
		t.Fatalf("riff size %d, want %d", got, len(out)-8)
	}
	if flags := out[20]; flags&0x0C != 0 || flags&0x10 == 0 {
		t.Fatalf("vp8x flags = %#x", flags)
	}
}

func TestStripRejectsGarbage(t *testing.T) {
	for _, b := range [][]byte{nil, []byte("hello"), {0xFF, 0xD8, 0xFF, 0xE1, 0xFF, 0xFF}} {
		if _, _, err := Strip(b); err == nil {
			t.Fatalf("expected error for %q", b)
		}
	}
}
