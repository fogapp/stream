# typed: false
# frozen_string_literal: true

require "rails_helper"

# think:docs/transcoding.md — think offers each pool of the household's
# machines as one of Stream's remote transcoders. Stream asks think for the
# work (Playback::ThinkLink); the machines reach only the run-signed
# /think/transcode/runs.
RSpec.describe "think's transcoders", type: :request do
  include ActiveSupport::Testing::TimeHelpers

  let(:endpoint) { "http://think:8081/think/v1/transcode" }
  let(:hello) do
    { encoder: "videotoolbox", hostname: "think", platform: "video/videotoolbox", ffmpeg: "9.0.2", worker: "think",
      filters: %w[scale scale_vt zscale tonemap] }
  end
  let(:pool) do
    { pool: "video/videotoolbox", name: "think · VideoToolbox", hello: hello, free: { interactive: 3, batch: 1 }, capacity: { interactive: 4, batch: 2 } }
  end

  around do |example|
    saved = ENV.to_h.slice("THINK_URL", "THINK_API_KEY")
    ENV["THINK_URL"] = "http://think:8081"
    ENV["THINK_API_KEY"] = "think-key"
    example.run
  ensure
    %w[THINK_URL THINK_API_KEY].each { |key| saved.key?(key) ? ENV[key] = saved[key] : ENV.delete(key) }
  end

  # think answers one poll with `answer`; what Stream asked is in @asked.
  def think_answers(answer = {})
    body = { pools: [ pool ], running: [], exited: [], progress: {}, poll_ms: 250 }.merge(answer)
    stub_request(:post, endpoint).with(headers: { "Authorization" => "Bearer think-key" })
      .to_return { |request| (@asked = JSON.parse(request.body)) && { status: 200, body: body.to_json, headers: { "Content-Type" => "application/json" } } }
  end

  def tick(answer = {})
    think_answers(answer)
    Playback::ThinkLink.tick
  end

  it "is off until think is connected" do
    expect(Playback::ThinkLink.configured?).to be(true)
    ENV.delete("THINK_API_KEY")
    expect(Playback::ThinkLink.configured?).to be(false)
  end

  it "knows a pool as one transcoder, however often think lists it, with the room think says" do
    expect(tick).to eq(Playback::ThinkLink::IDLE_EVERY)
    expect(@asked).to eq("start" => [], "stop" => [], "live" => [])
    node = TranscodeNode.pooled.sole
    expect(node).to have_attributes(pool: "video/videotoolbox", name: "think · VideoToolbox", encoder: "videotoolbox", max_sessions: 4, online?: true)
    expect(node.profile.hardware_tonemap?).to be(true)
    expect(node.pool_free("interactive")).to eq(3)
    expect(node.pool_free("batch")).to eq(1)
    expect(Playback::Placement.node_for_video).to eq(node)

    tick(pools: [ pool.merge(free: { interactive: 0, batch: 0 }) ])
    expect(TranscodeNode.pooled.sole).to eq(node)
    expect(Playback::Placement.node_for_video).to be_nil
  end

  it "lets a pool think stops listing go quiet" do
    tick
    node = TranscodeNode.pooled.sole
    travel_to(1.minute.from_now) do
      tick(pools: [])
      expect(node.reload.online?).to be(false)
      expect(Playback::Placement.node_for_video).to be_nil
    end
  end

  context "with a run for one of think's pools" do
    let(:household) { create_household }
    let(:file) do
      root = build_root("h264_aac.mp4" => "h264_aac.mp4")
      library = create_library(household: household, roots: root)
      path = File.join(root, "h264_aac.mp4")
      MediaFile.create!(household: household, library: library, path: path, size: File.size(path), mtime: Time.current, state: "discovered")
    end
    let(:session) do
      movie = Movie.create!(household: household, library: file.library, title: "T")
      PlaybackSession.create!(household: household, profile: Profile.default_for(household), playable: movie, media_file: file,
        method: "video_transcode", decision: {}, started_at: Time.current, last_seen_at: Time.current)
    end
    let(:node) do
      tick
      TranscodeNode.pooled.sole
    end

    def start_run
      handle = Playback::Runner.start_remote(node, session: session) { |source| [ "ffmpeg", *source.args, "{out}/index.m3u8" ] }
      TranscodeRun.find(handle.run_id)
    end

    it "hands it over with its pool, class, outputs and a signed upload address, until think has it" do
      run = start_run
      run_token = Playback::RunToken.issue(run)
      expect(run.argv).to include("{server}/think/transcode/runs/#{run_token}/source")

      # think didn't hear the first time: the run is still to start.
      expect(tick).to eq(Playback::ThinkLink::BUSY_EVERY)
      expect(@asked["start"].sole).to include("id" => run.id, "pool" => "video/videotoolbox", "class" => "interactive", "argv" => run.argv,
        "outputs" => { "init" => [ "init.mp4" ], "stream" => "gop-*.m4s" },
        "upload" => "{server}/think/transcode/runs/#{run_token}/files/{name}")
      expect(@asked["live"]).to eq([ run.id ])
      expect(run.reload.state_enum).to eq(TranscodeRun::State::Pending)

      tick(running: [ run.id ])
      expect(@asked["start"].pluck("id")).to eq([ run.id ])
      expect(run.reload.state_enum).to eq(TranscodeRun::State::Running)
      tick(running: [ run.id ], progress: { run.id => 12.5 })
      expect(@asked).to include("start" => [], "live" => [ run.id ])
      expect(run.reload.progress_seconds).to eq(12.5)

      # The machine reads the original by the run token alone…
      get "/think/transcode/runs/#{run_token}/source"
      expect(response).to have_http_status(:ok)
      get "/think/transcode/runs/nonsense/source"
      expect(response).to have_http_status(:not_found)

      # …and uploads the same way.
      allow(Playback::NodeLink).to receive(:store).and_return(true)
      put "/think/transcode/runs/#{run_token}/files/gop-0.m4s", params: "bytes", headers: { "Content-Type" => "application/octet-stream" }
      expect(response).to have_http_status(:no_content)
      expect(Playback::NodeLink).to have_received(:store).with(run, "gop-0.m4s", anything, size: 5)

      # A run think reports ended is over, and its address stops working.
      tick(exited: [ { id: run.id, status: nil, log: "think: studio went away" } ])
      expect(run.reload).to have_attributes(state_enum: TranscodeRun::State::Exited, log_tail: "think: studio went away")
      get "/think/transcode/runs/#{run_token}/source"
      expect(response).to have_http_status(:not_found)
    end

    it "hands a pool as many optimized versions at once as all its batch room, and leaves the rest queued" do
      AppSetting.current.update!(optimize_quiet_start_hour: 0, optimize_quiet_end_hour: 0)
      names = %w[a.mp4 b.mp4 c.mp4]
      root = build_root(names.index_with { "h264_aac.mp4" })
      library = create_library(household: household, roots: root)
      versions = names.map do |name|
        path = File.join(root, name)
        file = MediaFile.create!(household: household, library: library, path: path, size: File.size(path), mtime: Time.current, state: "discovered")
        Media::FileProber.new(file).call
        OptimizedVersion.create!(household: household, media_file: file)
      end
      # Room for one now, and for two with the pool idle.
      expect(node.pool_free("batch")).to eq(1)
      expect(node.pool_capacity("batch")).to eq(2)
      optimizer = Playback::Optimizer.new(encoder: Playback::Encoders::Kind::Software, worker: "fog", log: ->(_) { })

      optimizer.tick(busy: false)
      expect(optimizer.jobs.size).to eq(2)
      expect(optimizer.jobs.map { |job| job.handle.node_id }.uniq).to eq([ node.id ])
      expect(versions.map { |version| version.reload.state_enum }.tally).to eq(
        OptimizedVersion::State::Encoding => 2, OptimizedVersion::State::Queued => 1
      )
      tick
      expect(@asked["start"].pluck("class")).to eq(%w[batch batch])

      # Someone watching doesn't stop them here: think makes the room.
      session.update!(transcode_node: node, state: "active")
      expect(node.live_video_sessions).to eq(1)
      optimizer.tick(busy: true)
      expect(optimizer.jobs.size).to eq(2)
    ensure
      optimizer&.stop
    end

    it "stops a run think still holds, and is done with it once think isn't" do
      run = start_run
      tick(running: [ run.id ])
      Playback::Runner::RemoteHandle.new(run_id: run.id, node_id: node.id).kill
      tick(running: [ run.id ])
      expect(@asked).to include("stop" => [ run.id ], "live" => [])
      expect(run.reload.state_enum).to eq(TranscodeRun::State::Stopping)
      tick
      expect(run.reload).to have_attributes(state_enum: TranscodeRun::State::Exited, failure: nil)
    end

    it "counts a run think no longer holds as lost, once it has had time to say so" do
      run = start_run
      tick(running: [ run.id ])
      tick
      expect(run.reload.state_enum).to eq(TranscodeRun::State::Running)
      travel_to(10.seconds.from_now) do
        tick
        expect(run.reload).to have_attributes(state_enum: TranscodeRun::State::Exited, failure_enum: TranscodeRun::Failure::Lost)
      end
    end

    it "keeps a run for a transcoder that's switched off to itself" do
      run = start_run
      node.update!(enabled: false)
      tick
      expect(@asked).to include("start" => [], "live" => [])
      expect(run.reload.state_enum).to eq(TranscodeRun::State::Pending)
    end
  end

  it "keeps think's room out of an admin's hands" do
    tick
    node = TranscodeNode.pooled.sole
    admin = create_user(household: create_household, role: "admin")
    patch "/api/v1/transcode_nodes/#{node.id}", params: { max_sessions: 2 }, headers: auth_headers(admin)
    expect(response).to have_http_status(:unprocessable_content)
    get "/api/v1/transcode_nodes", headers: auth_headers(admin)
    expect(json.to_s).to include("video/videotoolbox")
  end
end
