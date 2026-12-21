GOARCH ?= amd64

.PHONY: api build deploy

# Local development: http://localhost:3000, with a fake signed-in user instead of Google.
api:
	DEV_FAKE_USER=$${DEV_FAKE_USER:-dev@example.com} go run .

# A Linux binary for the server, with app/ embedded.
build:
	CGO_ENABLED=0 GOOS=linux GOARCH=$(GOARCH) go build -trimpath -ldflags="-s -w" -o build/app .

# Deploy from a laptop: put CRAFTIT_URL/PROJECT/TOKEN in .env.deploy, then make deploy
deploy: build
	@set -a; [ -f .env.deploy ] && . ./.env.deploy; set +a; ./scripts/deploy.sh build/app
