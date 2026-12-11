package routes

import (
	"net/http"

	"lib/stdcors"
	"lib/stdhttp"

	"serving/app/pkg/analytics"
	"serving/app/pkg/requestid"
	"serving/config"
	"serving/web/middlewares/accesslog"
)

func buildCORSMiddleware() func(http.Handler) http.Handler {
	return stdcors.Middleware(stdcors.Options{
		AllowedOrigins: config.GetAllowedOrigins(),
		AllowedMethods: []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders: []string{
			"Accept", "Authorization", "Content-Type", "X-Request-Id",
			analytics.HeaderAnonymousID, analytics.HeaderSessionID, analytics.HeaderPlatform,
			analytics.HeaderAppVersion, analytics.HeaderOSVersion, analytics.HeaderDevice,
		},
		MaxAge: 300,
	})
}

func wrapAPI(handler http.Handler) http.Handler {
	return stdhttp.Chain(handler,
		stdhttp.Recover,
		buildCORSMiddleware(),
		requestid.Middleware,
		analytics.Middleware,
		accesslog.Middleware,
		limitBody, // see limits.go
		rateLimit,
	)
}
