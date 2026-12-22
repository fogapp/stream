# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Creators::Voice do
  include RequestHelpers

  let(:household) { create_household }
  let(:creator) { Creator.create!(household: household, name: "Northernlion") }
  let(:own) { creator.channels.create!(household: household, title: "Northernlion", youtube_id: CreatorHelpers::NL, role: "official") }
  let(:show) { creator.channels.create!(household: household, title: "A show", youtube_id: FakeYoutube::HOST, role: "guest") }
  let(:shelf) { create_library(household: household, roots: build_root, kind: "channels", name: "YouTube") }
  let(:listening) { instance_double(Creators::Listening) }
  let(:voice) { described_class.new(creator, listening: listening).tap { |made| allow(made).to receive(:sleep) } }
  # Whose voice is in which file, a piece each.
  let(:heard) { {} }

  before do
    stub_const("ENV", ENV.to_h.merge("THINK_URL" => "http://think.lan", "THINK_API_KEY" => "key", "STREAM_CACHE_DIR" => build_root))
    creator.facts.create!(household: household, kind: "channel", key: CreatorHelpers::NL, value: "Northernlion", source: "youtube")
    allow(listening).to receive(:call) { |path, *, **| heard.fetch(File.basename(path)) }
  end

  HIM = [ 1.0, 0.0, 0.0 ].freeze
  HOST = [ 0.1, Math.sqrt(0.99), 0.0 ].freeze

  def said(him: 0, host: 0, model: "eres2net-en")
    ([ HIM ] * him + [ HOST ] * host).map { |numbers| Think::Voices::Print.new(model: model, numbers: numbers) }
  end

  def video(on, id, here: nil, **given)
    found = creator.videos.create!(household: household, creator_channel: on, youtube_id: id.ljust(11, "0"), title: "#{id} ft. Northernlion", role: on.role,
      score: on == own ? 1.0 : 0.55, duration: 900, published_at: 2.days.ago, **given)
    return found unless here

    heard["#{id}.mp4"] = here
    place = Channel.find_or_create_by!(household: household, library: shelf, folder: on.title) { |made| made.title = on.title }
    file = MediaFile.create!(household: household, library: shelf, path: "/yt/#{id}.mp4", size: 1, mtime: Time.current, state: "probed", duration_seconds: 900)
    Video.create!(household: household, library: shelf, channel: place, title: id, source: "youtube", youtube_id: found.youtube_id).editions.create!(media_file: file)
    found
  end

  def learned = 3.times { |n| video(own, "own#{n}", here: said(him: 30, host: 5)) }

  it "learns them from their own videos, and is sure of a guest spot it hears them in" do
    learned
    guest = video(show, "guest", here: said(him: 10, host: 30))
    without = video(show, "without", here: said(him: 1, host: 39))
    expect(voice.call).to eq(2)
    expect(creator.reload.voice).to have_attributes(videos: 3, model: "eres2net-en")
    expect(guest.reload).to have_attributes(voice_share: 0.25, score: 0.85, role: "guest")
    expect(guest.reasons.last).to eq("kind" => "voice", "text" => "Sounds like them for 25% of it")
    # Not hearing them changes nothing.
    expect(without.reload).to have_attributes(voice_share: 0.0, score: 0.5)
    expect(voice.call).to eq(0)
  end

  it "needs several of their own, all with the one voice in them" do
    2.times { |n| video(own, "own#{n}", here: said(him: 30)) }
    video(show, "guest", here: said(him: 40))
    expect(voice.call).to eq(0)
    expect(creator.reload.voice).not_to be_known

    # One long talk by a guest isn't their voice.
    video(own, "own3", here: said(host: 200))
    creator.voice.update!(tried_at: 2.days.ago)
    described_class.new(creator, listening: listening).call
    expect(creator.reload.voice).not_to be_known
  end

  it "takes a small copy of the sound of one that isn't here, and keeps none of it" do
    learned
    guest = video(show, "guest")
    video(show, "endless", duration: 9000)
    asked = nil
    allow(Youtube::YtDlp).to receive(:download) do |url, args|
      asked = [ url, args ]
      path = File.join(args.find { |arg| arg.start_with?("home:") }.delete_prefix("home:"), "sound.webm")
      File.write(path, "x")
      heard["sound.webm"] = said(him: 40)
      ToolRunner::Result.new(status: 0, stdout: "#{path}\n", stderr: "")
    end
    expect(voice.call).to eq(1)
    expect(asked.first).to eq("https://www.youtube.com/watch?v=guest000000")
    expect(asked.last).to include("-f", described_class::FORMAT)
    expect(guest.reload).to have_attributes(voice_share: 1.0, score: 0.85)
    expect(Dir.children(ENV.fetch("STREAM_CACHE_DIR"))).to be_empty
    expect(YoutubeDownload.count).to eq(0)
  end

  it "stops when YouTube says no, keeps what it had heard, and says so" do
    learned
    here = video(show, "here", here: said(him: 40), published_at: 1.hour.ago)
    refused = video(show, "refused")
    later = video(show, "later", published_at: 9.days.ago)
    allow(Youtube::YtDlp).to receive(:download).and_raise(Youtube::YtDlp::Error, "Sign in to confirm you're not a bot")
    voice.call
    expect(Youtube::YtDlp).to have_received(:download).once
    expect(here.reload.score).to eq(0.85)
    expect([ refused, later ].map { |video| video.reload.voice_checked_at.present? }).to eq([ true, false ])
    expect(Creators::Learning.new(creator.reload).call[:voice]).to include(videos: 3, checked: 2, heard: 1, last_error: /not a bot/)
  end

  it "waits when think is away, and does nothing without it" do
    learned
    allow(listening).to receive(:call).and_raise(Think::Voices::Error, "think is away")
    expect(voice.call).to eq(0)
    expect(creator.reload.voice).to have_attributes(last_error: "think is away", videos: 0)

    stub_const("ENV", ENV.to_h.except("THINK_URL"))
    expect(Creators::Learning.new(creator).call[:voice]).to be_nil
    clear_enqueued_jobs
    expect(described_class.new(creator, listening: listening).call).to eq(0)
  end

  it "leaves talk about them, and what someone has judged, alone" do
    learned
    video(show, "about", here: said(him: 40), role: "about")
    judged = video(show, "judged", here: said(him: 40))
    CreatorVerdict.create!(household: household, creator: creator, youtube_id: judged.youtube_id, title: "x", reason: "not_them", match_said: 0.5)
    expect(voice.call).to eq(0)
  end

  describe Creators::Listening do
    it "hears short pieces from all through a file, and skips silence" do
      sent = []
      voices = instance_double(Think::Voices)
      allow(voices).to receive(:print) { |wav| sent << wav.binread && Think::Voices::Print.new(model: "m", numbers: [ 1.0 ]) }
      Dir.mktmpdir do |dir|
        path = File.join(dir, "tone.wav")
        # A tone for twenty seconds, then nothing for twenty.
        ToolRunner.run([ "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=20", "-af", "apad=pad_dur=20", path ], timeout: 30)
        expect(described_class.new(voices: voices).call(path, 40.0, most: 4).size).to eq(2)
        expect { described_class.new(voices: voices).call(File.join(dir, "none.wav"), 40.0, most: 4) }.to raise_error(described_class::Error)
      end
      wav = sent.first
      expect([ wav[0, 4], wav[8, 8], wav[24, 4].unpack1("V"), wav[40, 4].unpack1("V") ]).to eq([ "RIFF", "WAVEfmt ", 16_000, described_class::PIECE_BYTES ])
      expect(wav.bytesize).to eq(44 + described_class::PIECE_BYTES)
    end
  end

  describe Think::Voices do
    let(:wav) { Pathname.new(File.join(build_root, "a.wav")).tap { |path| path.binwrite("RIFF") } }

    it "answers with a voice as numbers of unit length, and says when think can't" do
      stub_request(:post, "http://think.lan/v1/audio/voiceprints").with(headers: { "Authorization" => "Bearer key" })
        .to_return({ status: 200, body: { model: "eres2net-en", embedding: [ 3.0, 4.0 ] }.to_json }, { status: 200, body: { error: "no" }.to_json }, { status: 503, body: "" })
      expect(described_class.new.print(wav)).to have_attributes(model: "eres2net-en", numbers: [ 0.6, 0.8 ])
      2.times { expect { described_class.new.print(wav) }.to raise_error(described_class::Error) }
    end
  end
end
