package main

import (
	"embed"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
)

func init() {
	// Not in Go's built-in table, and the server may have no /etc/mime.types.
	mime.AddExtensionType(".webmanifest", "application/manifest+json")
	mime.AddExtensionType(".woff2", "font/woff2")
}

// frontend serves the app from app/ (no build step). Paths without an extension that aren't
// files get index.html; missing files (paths with an extension) get 404.
// File names aren't hashed, so nothing is cached as immutable: every response is no-cache and the
// app's own service worker keeps the offline copy.
func frontend(files embed.FS) http.Handler {
	root, _ := fs.Sub(files, "app")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		// A folder with its own index.html (/docs/, /docs/tracker/, /whw/) is served as a page of its own.
		if st, err := fs.Stat(root, name); name != "" && err == nil && st.IsDir() {
			if _, err := fs.Stat(root, path.Join(name, "index.html")); err == nil {
				if !strings.HasSuffix(r.URL.Path, "/") {
					http.Redirect(w, r, r.URL.Path+"/", http.StatusMovedPermanently)
					return
				}
				name = path.Join(name, "index.html")
			}
		}
		if st, err := fs.Stat(root, name); name == "" || err != nil || st.IsDir() {
			// A missing file (an image not drawn yet, say) is a 404, so the page's fallback runs
			// at once. Only extensionless paths are app routes that get the page itself.
			if name != "" && err != nil && path.Ext(name) != "" {
				http.NotFound(w, r)
				return
			}
			name = "index.html"
		}
		w.Header().Set("Cache-Control", "no-cache")
		if name == "sw.js" {
			w.Header().Set("Service-Worker-Allowed", "/")
		}
		http.ServeFileFS(w, r, root, name)
	})
}
