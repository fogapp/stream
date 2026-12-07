# typed: false
# frozen_string_literal: true

require "rails_helper"
require "open3"

# think's video work end to end (think:docs/transcoding.md): Stream on a
# real Puma, asking a real think server for the work (Playback::ThinkLink),
# and a machine joined to that server running this machine's ffmpeg,
# confined as think confines it — all of think's side run from a think
# checkout by its e2e harness. Nothing here is a stand-in for think.
# Opt-in: it needs Go, Postgres' initdb and the think repo (THINK_REPO,
# default ../think), and a machine whose ffmpeg has a hardware encoder for
# think to pool.
RSpec.describe "think's transcoders, end to end" do
  think_repo = File.expand_path(ENV.fetch("THINK_REPO", File.join(__dir__, "../../../../think")))
  go = [ "/opt/homebrew/bin/go", "/usr/local/go/bin/go", "/usr/bin/go" ].find { |path| File.executable?(path) }
  runnable = go && File.exist?(File.join(think_repo, "internal/hub/e2eharness/main.go")) && RUBY_PLATFORM.include?("darwin")

  before do
    skip "needs Go, a think checkout (THINK_REPO) and a Mac's VideoToolbox" unless runnable
    require_ffprobe!
    WebMock.disable_net_connect!(allow_localhost: true)
    @cache = Dir.mktmpdir("stream-cache")
    allow(Playback::Signal).to receive(:request) { |session_id, gop| supervisor.request(session_id, gop) }
    @publishing = publish_runs { supervisor }

    @server = Puma::Server.new(Rails.application, nil, min_threads: 2, max_threads: 8, log_writer: Puma::LogWriter.null)
    @port = @server.add_tcp_listener("127.0.0.1", 0).addr[1]
    @server.run

    env = { "APP_URL" => "http://127.0.0.1:#{@port}", "PATH" => "#{File.dirname(go)}:/opt/homebrew/bin:#{ENV.fetch('PATH', '')}" }
    # Its own process group: `go run` doesn't pass a TERM on to the harness
    # it built, which then never stops its Postgres. Every run left two
    # clusters behind until the Mac's shared memory ran out and initdb failed.
    @think_in, @think_out, @think_wait = Open3.popen2e(env, go, "run", "-tags", "e2e", "./internal/hub/e2eharness", chdir: think_repo,
      pgroup: true)
    @think_log = +""
    @think_reader = Thread.new { @think_out.each_line { |line| @think_log << line } }
    wait_for(timeout: 240) { @think_log.include?("ready url=") || !@think_wait.alive? }
    raise "think's harness didn't start:\n#{@think_log}" unless @think_wait.alive?

    ready = @think_log[/^ready url=(\S+) key=(\S+)$/]
    stub_const("ENV", ENV.to_h.merge("STREAM_CACHE_DIR" => @cache, "THINK_URL" => Regexp.last_match(1), "THINK_API_KEY" => Regexp.last_match(2)))
    raise "think's harness said nothing to connect with:\n#{@think_log}" if ready.nil?

    # What bin/transcoder's thread does: ask think, a few times a second.
    @asking = Thread.new do
      loop do
        ActiveRecord::Base.connection_pool.with_connection { Playback::ThinkLink.tick }
        sleep 0.1
      rescue StandardError => e
        @think_log << "tick: #{e.class}: #{e.message}\n"
        sleep 0.5
      end
    end
    wait_for(timeout: 60) { TranscodeNode.pooled.first&.online? }
    @node = TranscodeNode.pooled.sole
  end

  after do
    @publishing&.kill
    supervisor.stop_all
    @asking&.kill
    stop_think
    @server&.stop(true)
    WebMock.disable_net_connect!(allow_localhost: false)
    FileUtils.rm_rf(@cache) if @cache
  end

  let(:supervisor) { Playback::Supervisor.new(encoder: Playback::Encoders::Kind::Software, log: ->(_) { }) }
  let(:household) { Household.create!(name: "Stream") }
  let(:chrome) do
    Playback::Capabilities.from_json("hls" => "mse", "containers" => %w[mp4], "video" => %w[h264], "audio" => %w[aac], "max_audio_channels" => 2)
  end

  # TERM to the whole group, so the harness stops its Postgres; KILL only if
  # it won't.
  def stop_think
    return unless @think_wait

    group = -@think_wait.pid
    Process.kill("TERM", group)
    deadline = Time.current + 20
    sleep 0.2 while group_alive?(group) && Time.current < deadline
    Process.kill("KILL", group) if group_alive?(group)
  rescue Errno::ESRCH
    nil
  end

  def group_alive?(group)
    Process.kill(0, group)
    true
  rescue Errno::ESRCH
    false
  end

  def wait_for(timeout: 30)
    deadline = Time.current + timeout
    until yield
      raise "timed out\n#{@think_log}" if Time.current > deadline

      sleep 0.1
    end
  end

  def session_for(fixture)
    root = build_root(fixture => fixture)
    library = create_library(household: household, roots: root)
    path = File.join(root, fixture)
    file = MediaFile.create!(household: household, library: library, path: path, size: File.size(path), mtime: Time.current, state: "discovered")
    Media::FileProber.new(file).call
    file.reload
    times, source = Media::KeyframeIndex.from_container(file)
    Media::KeyframeIndex.store(file, times || Media::Keyframes::PacketScan.keyframes_ms(file.path), source || Media::KeyframeIndex::Source::Packets)
    decision = Playback::Decision.new(file, chrome, max_height: 2160)
    movie = Movie.create!(household: household, library: file.library, title: "T")
    PlaybackSession.create!(household: household, profile: Profile.default_for(household), playable: movie, media_file: file,
      method: decision.method.serialize, decision: decision.to_h, started_at: Time.current, last_seen_at: Time.current,
      transcode_node: @node)
  end

  def stream_file(session)
    web = Playback::Segments.new(session)
    out = File.join(@cache, "joined-#{SecureRandom.hex(3)}.mp4")
    File.open(out, "wb") do |file|
      file.write(File.binread(web.init))
      Playback::SegmentPlan.for(session).segments.each_index { |index| file.write(File.binread(web.segment(index))) }
    end
    out
  end

  def video_of(path)
    JSON.parse(ToolRunner.run(%W[ffprobe -v error -show_streams -of json #{path}]).stdout)["streams"].find { |s| s["codec_type"] == "video" }
  end

  it "knows think's pool as one transcoder, with the media engine's encoder and room" do
    expect(@node).to have_attributes(name: "think · VideoToolbox", pool: "video/videotoolbox", encoder: "videotoolbox")
    expect(@node.max_sessions).to be_positive
  end

  it "tone-maps an HDR session on think's machine, and serves segments from what it uploaded" do
    session = session_for("hevc_main10_hdr10.mkv")
    joined = stream_file(session)
    run = TranscodeRun.find_by(playback_session: session)
    expect(run).to have_attributes(transcode_node_id: @node.id)
    expect(run.argv.join(" ")).to include("{server}/think/transcode/runs/", "scale_vt")
    expect(video_of(joined)).to include("codec_name" => "h264", "pix_fmt" => "yuv420p", "color_transfer" => "bt709")
    expect(ToolRunner.run(%W[ffmpeg -v error -i #{joined} -f null -]).stderr).to eq("")

    supervisor.stop(session.id)
    wait_for { run.reload.state_enum == TranscodeRun::State::Exited }
  end
end
