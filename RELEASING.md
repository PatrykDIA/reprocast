# Releasing Reprocast

The CLI, web app and MCP server ship together. The npm package is the primary distribution. The Python wheel includes the same JS files and a launcher. Both require Node.js 22.13 or newer on PATH. The Homebrew tap provides Node automatically.

## Verify and build

Use a clean checkout and run the following commands from its root with Node, Git, npm and Python 3.10+ available. Install setuptools 77 or newer and wheel in a build environment first. The wheel builder does not fetch packages.

```sh
node --test
node bin/repro.mjs mcp --help
node -e "require('node:fs').mkdirSync('dist',{recursive:true})"
npm pack --ignore-scripts --pack-destination dist
python scripts/build-wheel.py
```

Install each artifact in its own temporary environment. Run `reprocast --version`, `reprocast pack --notes example` and the [MCP smoke test](docs/mcp.md). Test screen and microphone permissions manually before claiming device support on a particular OS. Review the tarball and wheel for unintended files. Keep local recordings, transcripts, models and credentials out of releases.

## Publish the verified files

The initial GitHub project name is `PatrykDIA/Open-Source-Screen-Audio-Bug-Triage-CLI-Web-App`. The release links and package metadata target `PatrykDIA/reprocast`. Confirm the GitHub account and repository permissions first. Rename the original project in GitHub, change the origin to the new URL and push the reviewed commit to `main` without force.

1. Create the GitHub release at the tested commit with tag `v0.2.0`. Attach the npm tarball, Python wheel, source ZIP, demo MP4 and `SHA256SUMS`. The Homebrew formula must match the exact SHA-256 of that tarball. A rebuilt archive can have different bytes. Update the checksum before releasing if necessary.
2. Authenticate to npm and check `npm whoami`. Recheck name availability. Use `npm publish ./dist/reprocast-0.2.0.tgz --access public --dry-run` to review the local tarball. Keep the leading `./` so npm treats the argument as a file. Run `npm publish ./dist/reprocast-0.2.0.tgz --access public` and complete [npm's publishing verification](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification/). Verify the public version and integrity.
3. With a PyPI account and Twine in the build environment, run `python -m twine check dist/*.whl` and upload only the tested wheel with `python -m twine upload dist/reprocast-0.2.0-py3-none-any.whl`. Use the official [PyPI publishing instructions](https://packaging.python.org/en/latest/tutorials/packaging-projects/). Never commit credentials.
4. The GitHub project itself is a [custom Homebrew tap](https://docs.brew.sh/How-to-Create-and-Maintain-a-Tap). Once the repository and release asset are public, check it on a Homebrew host.

```sh
brew tap patrykdia/reprocast https://github.com/PatrykDIA/reprocast.git
brew install patrykdia/reprocast/reprocast
brew test patrykdia/reprocast/reprocast
```

## After launch

Check that each public link works from a signed-out session. Publish a demo in a community that welcomes project launches, identify yourself as the maintainer and invite reproducible feedback. Track outside contributions, concrete issue reports and sustained weekly package downloads separately. Exclude your own tests and known automation where possible. Download counts are not counts of unique users.
