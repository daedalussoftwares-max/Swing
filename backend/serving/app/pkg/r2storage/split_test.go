package r2storage

import (
	"testing"

	"lib/stdid"
)

func TestBucketForSplit(t *testing.T) {
	c := &Client{bucket: "pub", privateBucket: "priv", publicBaseURL: "https://pub.r2.dev"}
	cases := map[string]string{
		"avatars/x/y.jpg": "pub",
		"status/x/y.jpg":  "priv",
		"chat/x/c/y.jpg":  "priv",
	}
	for key, want := range cases {
		if got := c.bucketFor(key); got != want {
			t.Errorf("bucketFor(%q) = %q, want %q", key, got, want)
		}
	}
	if !c.Split() {
		t.Error("Split() = false")
	}
}

func TestNewWithoutPrivateBucketSharesBucket(t *testing.T) {
	c, err := New(Config{AccountID: "a", AccessKeyID: "k", SecretAccessKey: "s", Bucket: "pub", PublicBaseURL: "https://pub.r2.dev/"})
	if err != nil {
		t.Fatal(err)
	}
	if c.Split() || c.bucketFor("chat/x/c/y.jpg") != "pub" {
		t.Fatal("expected single-bucket fallback")
	}
}

func TestValidateAvatarURL(t *testing.T) {
	me, _ := stdid.New()
	other, _ := stdid.New()
	base := "https://pub.r2.dev"
	ok := []string{"", base + "/avatars/" + me.String() + "/a.jpg"}
	bad := []string{
		base + "/avatars/" + other.String() + "/a.jpg",
		base + "/chat/" + me.String() + "/c/a.jpg",
		base + "/avatars/" + me.String() + "/../x.jpg",
		base + "/avatars/" + me.String() + "/",
		"https://evil.example/avatars/" + me.String() + "/a.jpg",
	}
	for _, u := range ok {
		if err := ValidateAvatarURL(u, base, me); err != nil {
			t.Errorf("%q rejected: %v", u, err)
		}
	}
	for _, u := range bad {
		if err := ValidateAvatarURL(u, base, me); err == nil {
			t.Errorf("%q accepted", u)
		}
	}
	c := &Client{publicBaseURL: base}
	if k := c.AvatarKeyFromURL(base + "/avatars/" + me.String() + "/a.jpg"); k != "avatars/"+me.String()+"/a.jpg" {
		t.Errorf("AvatarKeyFromURL = %q", k)
	}
}
