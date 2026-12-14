.PHONY: frontend

# Builds CodeMirror and xterm.js into static/vendor/ (committed). Runs npm only inside docker.
FRONTEND_BUILD := npm install --silent \
	&& node_modules/.bin/esbuild editor.js   --bundle --format=esm --minify --outfile=build/editor.js \
	&& node_modules/.bin/esbuild terminal.js --bundle --format=esm --minify --outfile=build/terminal.js \
	&& cp node_modules/@xterm/xterm/css/xterm.css build/xterm.css

frontend:
	mkdir -p frontend/build
	docker run --rm \
		--user "$(shell id -u):$(shell id -g)" -e HOME=/tmp \
		-v "$(CURDIR)/frontend:/frontend" \
		-w /frontend \
		node:alpine \
		sh -c "$(FRONTEND_BUILD)"
	mkdir -p static/vendor
	cp frontend/build/editor.js frontend/build/terminal.js frontend/build/xterm.css static/vendor/
