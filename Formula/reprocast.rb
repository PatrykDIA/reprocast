class Reprocast < Formula
  desc "Capture, transcribe, and share bug evidence with coding agents over MCP"
  homepage "https://github.com/PatrykDIA/reprocast"
  url "https://github.com/PatrykDIA/reprocast/releases/download/v0.2.0/reprocast-0.2.0.tgz"
  sha256 "909660aa6008399c213ceb870a0fbb5203883c10924c16f5b97f0f462982bf53"
  license "MIT"

  depends_on "node"

  def install
    libexec.install "bin", "src", "public", "package.json"
    (bin/"reprocast").write <<~SH
      #!/bin/sh
      exec "#{Formula["node"].opt_bin}/node" "#{libexec}/bin/repro.mjs" "$@"
    SH
    chmod 0755, bin/"reprocast"
  end

  def caveats
    <<~EOS
      For recording, install FFmpeg. For speech, install whisper.cpp and set
      REPROCAST_MODEL to a local GGML model file. Both are optional.
    EOS
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/reprocast --version").strip
    assert_match "example", shell_output("#{bin}/reprocast pack --notes example")
  end
end
