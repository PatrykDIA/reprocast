class Reprocast < Formula
  desc "Capture, transcribe, and share bug evidence with coding agents over MCP"
  homepage "https://github.com/PatrykDIA/reprocast"
  url "https://github.com/PatrykDIA/reprocast/releases/download/v0.3.0/reprocast-0.3.0.tgz"
  sha256 "a8d6639f40804f67772c5ccf8796e7acccff3a36f9275355880a6b41104f1a84"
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
