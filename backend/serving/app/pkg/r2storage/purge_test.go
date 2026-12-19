package r2storage

import (
	"context"
	"errors"
	"testing"

	"lib/stdid"
)

func mustUUID(t *testing.T, s string) stdid.UUID {
	t.Helper()
	id, err := stdid.Parse(s)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestAccountMediaPrefixes(t *testing.T) {
	me := mustUUID(t, "11111111-1111-4111-8111-111111111111")
	partner := mustUUID(t, "22222222-2222-4222-8222-222222222222")
	chat := mustUUID(t, "33333333-3333-4333-8333-333333333333")

	got := AccountMediaPrefixes(me, []ChatRef{
		{ChatID: chat, PartnerID: partner},
		{ChatID: chat, PartnerID: me},              // self: already covered
		{ChatID: stdid.UUID{}, PartnerID: partner}, // zero chat: skipped
	})
	want := []string{
		"avatars/11111111-1111-4111-8111-111111111111/",
		"status/11111111-1111-4111-8111-111111111111/",
		"chat/11111111-1111-4111-8111-111111111111/",
		"chat/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/",
	}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("prefix %d = %q, want %q", i, got[i], want[i])
		}
	}
}

func TestDeletePrefixRejectsUnsafePrefixes(t *testing.T) {
	c := &Client{}
	for _, p := range []string{
		"",
		"avatars/",
		"avatars/not-a-uuid/",
		"avatars/11111111-1111-4111-8111-111111111111", // no trailing slash
		"other/11111111-1111-4111-8111-111111111111/",
		"chat/../11111111-1111-4111-8111-111111111111/",
	} {
		if _, err := c.DeletePrefix(context.Background(), p); !errors.Is(err, ErrInvalidMediaKey) {
			t.Errorf("DeletePrefix(%q) err = %v, want ErrInvalidMediaKey", p, err)
		}
	}
}
