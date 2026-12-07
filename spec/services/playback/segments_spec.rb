# typed: false
# frozen_string_literal: true

require "rails_helper"

# Waiting for the transcoder holds a Puma thread, so the wait ends as soon
# as nothing will come of it — including when the session is let go (a
# channel changed away from) while a segment request is still waiting.
RSpec.describe Playback::Segments do
  before do
    require_ffprobe!
    @cache = Dir.mktmpdir("stream-cache")
    stub_const("ENV", ENV.to_h.merge("STREAM_CACHE_DIR" => @cache))
    # No transcoder: nothing is ever made.
    allow(Playback::Signal).to receive(:request)
  end

  after { FileUtils.rm_rf(@cache) }

  let(:household) { Household.create!(name: "Stream") }
  let(:chrome) { Playback::Capabilities.from_json("hls" => "mse", "containers" => %w[mp4], "video" => %w[h264], "audio" => %w[aac]) }
  let(:session) do
    root = build_root("Heat/Heat.mkv" => "h264_aac_ac3_subs.mkv")
    library = create_library(household: household, roots: root)
    path = File.join(root, "Heat/Heat.mkv")
    file = MediaFile.create!(household: household, library: library, path: path, size: File.size(path), mtime: Time.current, state: "discovered")
    Media::FileProber.new(file).call
    Media::KeyframeIndex.store(file.reload, [ 0 ], Media::KeyframeIndex::Source::Packets)
    decision = Playback::Decision.new(file, chrome)
    movie = Movie.create!(household: household, library: library, title: "Heat")
    PlaybackSession.create!(household: household, profile: Profile.default_for(household), playable: movie, media_file: file.reload,
      method: decision.method.serialize, decision: decision.to_h, started_at: Time.current, last_seen_at: Time.current)
  end

  it "tells a player that starts itself where the session starts, and says nothing for the top" do
    expect(described_class.new(session).playlist).not_to include("#EXT-X-START")

    session.update!(start_position_seconds: 1234.5)
    playlist = described_class.new(session).playlist
    expect(playlist).to include("#EXT-X-START:TIME-OFFSET=1234.500,PRECISE=YES")
    expect(playlist.index("#EXT-X-START")).to be < playlist.index("#EXTINF")
  end

  it "counts an init as ready only once a fragment beside it says ffmpeg finished it" do
    directory = Playback::Cache.directory(session.id)
    FileUtils.mkdir_p(directory)
    File.binwrite(Playback::Cache.init(session.id), "moov, half written")
    expect(Playback::Cache.init_ready?(session.id)).to be(false)
    File.binwrite(directory.join("gop-0.m4s"), "moof")
    expect(Playback::Cache.init_ready?(session.id)).to be(true)
  end

  it "keeps a built plan until the file's keyframe index changes" do
    first = Playback::SegmentPlan.for(session)
    expect(Playback::SegmentPlan.for(session)).to equal(first)
    Media::KeyframeIndex.store(session.media_file.reload, [ 0, 7000 ], Media::KeyframeIndex::Source::Packets)
    rebuilt = Playback::SegmentPlan.for(session)
    expect(rebuilt).not_to equal(first)
    expect(rebuilt.gop_starts).to eq([ 0, 7000 ])
  end

  it "stops waiting for a segment as soon as whoever asked has hung up" do
    gone = false
    web = described_class.new(session, gone: -> { gone })
    waiting = Thread.new { web.segment(0) }
    waiting.report_on_exception = false
    sleep 0.2
    expect(waiting).to be_alive
    gone = true
    expect { waiting.value }.to raise_error(described_class::Abandoned)
  end

  it "stops waiting for a segment once its session has ended" do
    expect(session.method_enum).to eq(PlaybackSession::Method::Remux)
    session.end!
    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    expect { described_class.new(session).segment(0) }.to raise_error(described_class::Ended, "the session ended")
    expect(Process.clock_gettime(Process::CLOCK_MONOTONIC) - started).to be < 1
  end

  it "gives a segment of several GOPs one deadline, not one per GOP" do
    Media::KeyframeIndex.store(session.media_file.reload, [ 0, 500, 1000 ], Media::KeyframeIndex::Source::Packets)
    stub_const("Playback::Segments::WAIT", 0.6)
    web = described_class.new(session)
    expect(Playback::SegmentPlan.for(session).segments.fetch(0).last_gop).to be > 0

    # The first GOP arrives late; the second never does. One deadline ends
    # the request at WAIT, where a fresh one per GOP would add WAIT again.
    arrival = Thread.new do
      sleep 0.4
      directory = Playback::Cache.directory(session.id)
      FileUtils.mkdir_p(directory)
      File.binwrite(directory.join("gop-0.m4s"), "moof")
    end
    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    expect { web.segment(0) }.to raise_error(described_class::Unavailable)
    arrival.join
    expect(Process.clock_gettime(Process::CLOCK_MONOTONIC) - started).to be < 0.85
  end

  it "looks at the session itself while waiting, not at the request's query cache" do
    web = described_class.new(session)
    PlaybackSession.cache do
      expect(web.send(:failure)).to be_nil
      # Behind Rails' back, as another process ending the session would be:
      # nothing here clears the query cache.
      PlaybackSession.connection.raw_connection.exec_params("UPDATE playback_sessions SET state = $1 WHERE id = $2",
        [ PlaybackSession::State::Ended.serialize, session.id ])
      expect(web.send(:failure)).to eq("the session ended")
    end
  end

  describe "when too many threads here are waiting already (Waiters)" do
    before do
      stub_const("Playback::Waiters::LIMIT", 0)
      stub_const("Playback::Waiters::CROWDED_WAIT", 0.3)
    end

    it "waits only a moment, then says to ask again rather than that anything failed" do
      started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      expect { described_class.new(session).segment(0) }.to raise_error(described_class::Crowded)
      expect(Process.clock_gettime(Process::CLOCK_MONOTONIC) - started).to be_between(0.25, 1.0)
      expect(Playback::Waiters.count).to eq(0)
    end

    it "still serves a segment that's already made, without waiting at all" do
      directory = Playback::Cache.directory(session.id)
      FileUtils.mkdir_p(directory)
      File.binwrite(directory.join("gop-0.m4s"), "moof")
      expect(described_class.new(session).segment(0)).to eq(directory.join("gop-0.m4s"))
    end
  end
end
