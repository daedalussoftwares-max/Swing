package legal

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPagesRender(t *testing.T) {
	for _, p := range Pages {
		rec := httptest.NewRecorder()
		Handler(p)(rec, httptest.NewRequest(http.MethodGet, p.Path, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status %d", p.Path, rec.Code)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
			t.Errorf("%s: content-type %q", p.Path, ct)
		}
		body := rec.Body.String()
		for _, want := range []string{"<title>" + p.Title, ContactEmail, DeveloperName, LastUpdated} {
			if !strings.Contains(body, want) {
				t.Errorf("%s: body missing %q", p.Path, want)
			}
		}
		if strings.Contains(body, "{{") {
			t.Errorf("%s: unrendered template tag", p.Path)
		}
	}
}
