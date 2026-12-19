// Package legal serves the public policy pages the Play Store and the app
// link to: privacy policy, terms, account deletion and child safety.
//
// They are plain HTML rendered once at startup from pages/*.html, so they
// load fast even on a small server and work with no database.
package legal

import (
	"bytes"
	"embed"
	"html/template"
	"net/http"
)

// Who runs the app and how to reach them. Shown on every page; Play Console
// uses the same email as the developer contact.
const (
	DeveloperName = "Daedalus Softwares"
	ContactEmail  = "daedalussoftwares@gmail.com"
	AppName       = "Swing"
	// LastUpdated is shown on every page — change it whenever the text changes.
	LastUpdated = "20 December 2026"
)

//go:embed pages/*.html
var pagesFS embed.FS

// Page is one public policy page.
type Page struct {
	Path  string // URL path, e.g. "/privacy"
	File  string // template in pages/
	Title string
}

// Pages lists every page, in the order they appear in the footer nav.
var Pages = []Page{
	{Path: "/privacy", File: "privacy.html", Title: "Privacy Policy"},
	{Path: "/terms", File: "terms.html", Title: "Terms of Service"},
	{Path: "/delete-account", File: "delete-account.html", Title: "Delete your account"},
	{Path: "/child-safety", File: "child-safety.html", Title: "Child Safety Standards"},
}

type pageData struct {
	Title         string
	Path          string
	AppName       string
	DeveloperName string
	ContactEmail  string
	LastUpdated   string
	Pages         []Page
}

// Handler returns an http.HandlerFunc for one page. It panics at startup if
// a template is broken, so a bad page never ships silently.
func Handler(p Page) http.HandlerFunc {
	body := render(p)
	return func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Type", "text/html; charset=utf-8")
		h.Set("Cache-Control", "public, max-age=3600")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:")
		_, _ = w.Write(body)
	}
}

func render(p Page) []byte {
	t := template.Must(template.ParseFS(pagesFS, "pages/layout.html", "pages/"+p.File))
	var buf bytes.Buffer
	err := t.ExecuteTemplate(&buf, "layout", pageData{
		Title:         p.Title,
		Path:          p.Path,
		AppName:       AppName,
		DeveloperName: DeveloperName,
		ContactEmail:  ContactEmail,
		LastUpdated:   LastUpdated,
		Pages:         Pages,
	})
	if err != nil {
		panic("legal: render " + p.File + ": " + err.Error())
	}
	return buf.Bytes()
}
