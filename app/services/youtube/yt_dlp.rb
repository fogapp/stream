# typed: strict
# frozen_string_literal: true

module Youtube
  # yt-dlp, the tool that talks to YouTube (PROPOSAL §5.4). The image bakes
  # one in; a newer copy that Stream updates itself lives in storage and
  # wins, because YouTube breaks old yt-dlps every few weeks. Every call is
  # argv-only through ToolRunner, with our config and nobody else's.
  module YtDlp
    extend T::Sig

    class Error < StandardError; end

    # Listing a channel's tab or resolving a link.
    LIST_TIMEOUT = 120
    # One video, at up to 4K, over a slow line.
    DOWNLOAD_TIMEOUT = T.let(3 * 3600, Integer)
    RELEASE_BINARIES = T.let({ "x86_64-linux" => "yt-dlp_linux", "aarch64-linux" => "yt-dlp_linux_aarch64",
                               "arm64-darwin" => "yt-dlp_macos", "x86_64-darwin" => "yt-dlp_macos" }.freeze, T::Hash[String, String])

    sig { returns(Pathname) }
    def self.managed_path
      StreamPaths.storage.join("tools", "yt-dlp")
    end

    sig { returns(String) }
    def self.path = managed_path.executable? ? managed_path.to_s : "yt-dlp"

    # nil when there's no yt-dlp to run.
    sig { returns(T.nilable(String)) }
    def self.version
      result = ToolRunner.run([ path, "--version" ], timeout: 30)
      result.success? ? result.stdout.strip.presence : nil
    rescue ToolRunner::Error, SystemCallError
      nil
    end

    # The version for Settings, without starting a Python each time it's
    # read: kept until the managed copy changes (an update writes a new
    # file), or an hour for one found on PATH.
    sig { returns(T.nilable(String)) }
    def self.cached_version
      changed = managed_path.executable? ? managed_path.mtime.to_i : nil
      Rails.cache.fetch([ "yt-dlp-version", path, changed ], expires_in: 1.hour, skip_nil: true) { version }
    end

    # yt-dlp's JSON for a URL (built by Urls, never pasted text).
    sig { params(url: String, args: T::Array[String]).returns(T::Hash[String, T.untyped]) }
    def self.json(url, args = [])
      result = run([ "--dump-single-json", *args, "--", url ], timeout: LIST_TIMEOUT)
      data = JSON.parse(result.stdout)
      raise Error, "yt-dlp answered with something that isn't an object" unless data.is_a?(Hash)

      data
    rescue JSON::ParserError
      raise Error, "yt-dlp's answer wasn't JSON"
    end

    # A listing says when each was posted only as YouTube's page does ("3
    # weeks ago"), and only when asked to.
    WITH_DATES = %w[--extractor-args youtubetab:approximate_date].freeze

    sig { params(entry: T::Hash[String, T.untyped]).returns(T.nilable(Time)) }
    def self.posted_at(entry) = entry["timestamp"].is_a?(Numeric) ? Time.zone.at(entry["timestamp"]).to_time : nil

    MISSING_TAB = /does not have a .* tab|not exist|404/i

    # One tab of a channel, listed. A channel with no Shorts or no streams
    # has no such tab, which is an empty one, not a failure.
    sig { params(youtube_id: String, tab: String, args: T::Array[String]).returns(T::Hash[String, T.untyped]) }
    def self.tab_listing(youtube_id, tab, args = [])
      json(Urls.tab_url(youtube_id, tab), [ "--flat-playlist", *args ])
    rescue Error => e
      raise unless tab != "videos" && e.message.match?(MISSING_TAB)

      {}
    end

    # The file a download's `--print after_move:filepath` named: the last
    # line. nil when it wrote nothing; an error when it wrote outside `within`.
    sig { params(result: ToolRunner::Result, within: String).returns(T.nilable(String)) }
    def self.written_path(result, within:)
      # A tool's output is bytes. As text, it's the same name as the one a row
      # keeps; as bytes, any name past ASCII would look like another file.
      path = result.stdout.dup.force_encoding(Encoding::UTF_8).lines.map(&:strip).reject(&:empty?).last
      return nil if path.nil?
      raise Error, "yt-dlp wrote outside its folder" unless Media::SafePath.within?(path, within)

      path
    end

    # The fields of one video Stream reads (Resolver, Hydrator, Sidecars).
    # Its whole JSON runs to megabytes — formats, and automatic captions
    # translated into every language (11 MB for one Brewers highlight) —
    # past what ToolRunner keeps, so the cut answer wasn't JSON.
    VIDEO_FIELDS = %w[id title fulltitle description upload_date webpage_url tags chapters channel channel_id channel_url
                      channel_handle uploader uploader_id uploader_url thumbnail thumbnails].freeze

    # One video's JSON, those fields only.
    sig { params(url: String).returns(T::Hash[String, T.untyped]) }
    def self.video(url)
      result = run([ "--no-playlist", "--print", "%(.{#{VIDEO_FIELDS.join(',')}})j", "--", url ], timeout: LIST_TIMEOUT)
      data = JSON.parse(result.stdout)
      raise Error, "yt-dlp answered with something that isn't an object" unless data.is_a?(Hash)

      data
    rescue JSON::ParserError
      raise Error, "yt-dlp's answer wasn't JSON"
    end

    sig { params(url: String, args: T::Array[String]).returns(ToolRunner::Result) }
    def self.download(url, args) = run([ *args, "--", url ], timeout: DOWNLOAD_TIMEOUT)

    # A live stream's HLS playlists (PROPOSAL §7.8), the best picture's and
    # the best sound's — YouTube serves them apart — or one that carries
    # both. None when the video isn't live: it passes the filter only while
    # it is.
    LIVE_FORMAT = "bv*[protocol^=m3u8]+ba[protocol^=m3u8]/b[protocol^=m3u8]"
    # A probe waits on this, so it's far shorter than a listing's.
    RESOLVE_TIMEOUT = 45

    sig { params(url: String).returns(T::Array[String]) }
    def self.live_urls(url)
      result = run([ "--match-filter", "is_live", "--format", LIVE_FORMAT, "--get-url", "--", url ], timeout: RESOLVE_TIMEOUT)
      result.stdout.lines.map(&:strip).select { |line| line.start_with?("https://") }
    end

    class Info < T::Struct
      const :data, T::Hash[String, T.untyped]
      # What yt-dlp warned of: MLB.tv's reason a broadcast has no formats
      # (a blackout, no subscription) is only ever a warning.
      const :warnings, T::Array[String]
    end

    # A page's JSON with its formats, even none, and the warnings with it —
    # for a source that picks its own format (LiveStreams::MlbSource). args
    # carries the sign-in (--netrc-location), never a password.
    sig { params(url: String, args: T::Array[String]).returns(Info) }
    def self.info(url, args = [])
      result = run([ "--dump-single-json", "--ignore-no-formats-error", *args, "--", url ], timeout: RESOLVE_TIMEOUT, warnings: true)
      data = JSON.parse(result.stdout)
      raise Error, "yt-dlp answered with something that isn't an object" unless data.is_a?(Hash)

      Info.new(data: data, warnings: result.stderr.lines.grep(/\AWARNING: /).map { |line| line.strip.delete_prefix("WARNING: ") })
    rescue JSON::ParserError
      raise Error, "yt-dlp's answer wasn't JSON"
    end

    # Brings the managed copy up to date, fetching it the first time.
    # Returns the version now in use.
    sig { returns(T.nilable(String)) }
    def self.update!
      target = managed_path
      if target.executable?
        ToolRunner.run([ target.to_s, "--update" ], timeout: 300)
      else
        binary = RELEASE_BINARIES["#{RbConfig::CONFIG['host_cpu'].sub('amd64', 'x86_64')}-#{RbConfig::CONFIG['host_os'][/linux|darwin/]}"]
        raise Error, "No yt-dlp build for this machine" if binary.nil?

        FileUtils.mkdir_p(target.dirname)
        Releases.new.fetch(binary, into: target)
        target.chmod(0o755)
      end
      version
    end

    sig { params(argv: T::Array[String], timeout: Integer, warnings: T::Boolean).returns(ToolRunner::Result) }
    def self.run(argv, timeout:, warnings: false)
      asks_youtube = youtube?(argv.last.to_s)
      Pace.youtube.spend(cost(argv)) if asks_youtube
      gently = asks_youtube && Pace.background ? GENTLY : []
      result = ToolRunner.run([ path, "--ignore-config", *(warnings ? [] : [ "--no-warnings" ]), "--no-progress", *gently, *argv ], timeout: timeout)
      return result if result.success?

      message = result.stderr.lines.grep(/ERROR/).last || result.stderr.lines.last || "exited #{result.status}"
      Pace.youtube.refused(message.strip.delete_prefix("ERROR: ")) if asks_youtube && REFUSED.match?(message)
      raise Error, message.strip.delete_prefix("ERROR: ").truncate(300)
    rescue ToolRunner::Timeout => e
      raise Error, e.message
    rescue SystemCallError => e
      raise Error, "Couldn't run yt-dlp: #{e.message}"
    end
    private_class_method :run

    # YouTube saying it's been asked too much, rather than that something's
    # wrong with a video. A 403 isn't here: it's as often a yt-dlp that
    # YouTube has moved on from.
    REFUSED = /confirm you.re not a bot|HTTP Error 429|Too Many Requests|isn.t available, try again later|rate.limited by YouTube/i
    # A listing is several pages, and nobody's in a hurry for them.
    GENTLY = %w[--sleep-requests 1].freeze
    # Entries on a page of a listing, and what a whole one is taken for.
    PER_PAGE = 30
    WHOLE_LISTING = 10.0
    # A video: its page, its player, and what comes with it.
    ONE_VIDEO = 4.0

    sig { params(url: String).returns(T::Boolean) }
    def self.youtube?(url) = url.match?(%r{\Ahttps://(?:[a-z]+\.)?(?:youtube\.com|youtu\.be)/})
    private_class_method :youtube?

    # About how many pages of the site it takes.
    sig { params(argv: T::Array[String]).returns(Float) }
    def self.cost(argv)
      return ONE_VIDEO unless argv.include?("--flat-playlist")

      at = argv.index("--playlist-end")
      at ? (argv.fetch(at + 1).to_f / PER_PAGE).ceil.to_f : WHOLE_LISTING
    end
    private_class_method :cost

    # yt-dlp's own release downloads, from GitHub.
    class Releases
      extend T::Sig
      include UpstreamHttpClient

      BASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download"

      sig { override.returns(String) }
      def service_name = "GitHub"

      sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
      def error_class = UpstreamHttpClient::Error

      sig { params(binary: String, into: Pathname).void }
      def fetch(binary, into:)
        partial = Pathname.new("#{into}.partial")
        http_get_file("#{BASE}/#{binary}", into: partial, max_bytes: 80 * 1024 * 1024, redirects_left: 5)
        partial.rename(into.to_s)
      end
    end
  end
end
