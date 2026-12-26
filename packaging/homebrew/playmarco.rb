cask "playmarco" do
  arch arm: "arm64", intel: "x64"

  version "2.0.0"
  sha256 arm:   "0000000000000000000000000000000000000000000000000000000000000000",
         intel: "0000000000000000000000000000000000000000000000000000000000000000"

  url "https://github.com/thiagomiranda3/Playmarco/releases/download/v#{version}/Playmarco-#{version}-mac-#{arch}.dmg"
  name "Playmarco"
  desc "Playtime goals and achievement management for your Steam library"
  homepage "https://github.com/thiagomiranda3/Playmarco"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :big_sur"

  app "Playmarco.app"

  zap trash: [
    "~/Library/Application Support/Playmarco",
    "~/Library/Preferences/local.playmarco.plist",
    "~/Library/Saved Application State/local.playmarco.savedState",
  ]

  caveats <<~EOS
    Playmarco is ad-hoc signed and not notarized by Apple, so macOS may refuse
    to open it the first time ("Playmarco is damaged" or "cannot be opened").
    Clear the quarantine attribute once after installing:

      xattr -dr com.apple.quarantine /Applications/Playmarco.app

    Or install without the quarantine attribute in the first place:

      brew install --cask --no-quarantine playmarco
  EOS
end
