# Moving the relay into its own repository

This directory is self-contained: Go module, tests, load test, Dockerfile, README, specification,
licence and GitHub workflows. Nothing outside it is needed to build or test it. Steps to give it
its own repository (delete this file afterwards):

1. **Create the repository** on GitHub, e.g. `Ralf1108/blindswitch` (empty, no README).
2. **Copy with history** (in the RunThemAll checkout):

   ```sh
   git subtree split --prefix=blindswitch -b relay-export
   git push https://github.com/Ralf1108/blindswitch.git relay-export:main
   git branch -D relay-export
   ```

   (Or simply copy the directory and commit, without history.)
3. **Module path** in the new repository: in `go.mod` change
   `module github.com/Ralf1108/RunThemAll/blindswitch` to `module github.com/Ralf1108/blindswitch`,
   then `go build ./... && go test ./...` (nothing imports the old path).
4. **Workflows** in `.github/workflows/` become active by themselves. Allow GitHub Actions to
   create releases and packages: *Settings → Actions → General → Workflow permissions → Read and
   write*. First release: `git tag v1.0.0 && git push origin v1.0.0` → binaries on the release
   page, image `ghcr.io/ralf1108/blindswitch:v1.0.0` (make the package public under
   *Packages → Package settings* if others should pull it).
5. **Host it**, e.g. on a small VPS:

   ```sh
   docker volume create blindswitch-data
   # config.json into the volume: {"origins": ["ralf1108.github.io"], "trustProxy": true}
   docker run -d --restart unless-stopped -v blindswitch-data:/data -p 127.0.0.1:8090:8090 \
     --read-only --cap-drop ALL --security-opt no-new-privileges \
     --memory 512m --cpus 2 --pids-limit 100 ghcr.io/ralf1108/blindswitch:latest
   ```

   behind Caddy (`relay.example.org { reverse_proxy localhost:8090 }`) for `wss://`; open only
   ports 80 and 443 in the firewall (the options: README, section Run it). On a server with 1–2
   cores set `"connections": {"max": 1000}`.
6. **In RunThemAll:**
   - set the hosted relay as default in `site/js/lobby.js` (`defaultRelay()`), so players do not
     have to enter it under *Server*;
   - replace `blindswitch/` with a link to the new repository (README, docs/development.md,
     docs/specification.md, docs/multiplayer-encryption.md mention it); keep `tests/netplay/`,
     they test the page against any running relay;
   - local development: run the relay from its repository or its Docker image
     (`docker run -p 8090:8090 ghcr.io/ralf1108/blindswitch`).

Compatibility: the page talks protocol `/v1` (see SPECIFICATION.md, section 8). As long as the
relay keeps `/v1`, page and relay can be released independently.
