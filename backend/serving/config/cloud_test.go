package config

import "testing"

// The cloud profiles must load with secrets coming only from env / the
// server's *.local.yaml, and prod must not count as a dev profile.
func TestCloudProfilesLoad(t *testing.T) {
	t.Setenv(envDatabaseURL, "postgres://x")
	t.Setenv(envJWTSecret, "secret")
	t.Setenv(argSetup, "cloud")
	for _, p := range []string{"prod", "staging"} {
		t.Setenv(argProfile, p)
		cfg, err := getConfig()
		if err != nil {
			t.Fatalf("%s: %v", p, err)
		}
		if cfg.Profile != p || !cfg.Server.TrustProxy || cfg.Server.Port != "8080" {
			t.Fatalf("%s: unexpected %+v", p, cfg.Server)
		}
	}
	t.Setenv(argProfile, "prod")
	cfg, _ := getConfig()
	selected = cfg
	if IsDev() {
		t.Fatal("prod must not be a dev profile")
	}
}
