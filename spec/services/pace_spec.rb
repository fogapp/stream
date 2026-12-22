# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Pace do
  include ActiveSupport::Testing::TimeHelpers

  let(:waited) { [] }

  # Time passes as it's waited for.
  before do
    freeze_time
    allow_any_instance_of(Pace).to receive(:pause) do |_, seconds| # rubocop:disable RSpec/AnyInstance
      waited << seconds
      travel(seconds.seconds)
    end
  end

  after { travel_back }

  it "never asks Wikimedia more than ten times in any minute, however much there is to ask" do
    asked = []
    30.times do |n|
      # Somebody searches in the middle of it all.
      if n == 12
        3.times { described_class.wikimedia.spend && asked << Time.current.to_f }
        described_class.wikimedia.spend
        asked << Time.current.to_f
      end
      described_class.in_background(patience: 120) { described_class.wikimedia.spend }
      asked << Time.current.to_f
    end
    expect(asked.map { |from| asked.count { |at| at >= from && at < from + 60 } }.max).to be <= 10
  end

  it "keeps some back for people, who don't wait for what's in the background" do
    described_class.in_background { 2.times { described_class.wikimedia.spend } }
    expect(waited).to be_empty
    3.times { described_class.wikimedia.spend }
    expect(waited).to be_empty
    expect { described_class.in_background(patience: 5) { described_class.wikimedia.spend } }.to raise_error(described_class::Wait)
  end

  it "asks YouTube for no more than its allowance an hour, whoever's asking" do
    spent = 0
    ends = 1.hour.from_now
    while Time.current < ends
      described_class.in_background(patience: 600) { described_class.youtube.spend(4.0) }
      spent += 4
    end
    expect(spent).to be_between(480, 565)
  end

  it "lets go of the thread rather than wait long, and says when to come back" do
    described_class.in_background { 16.times { described_class.youtube.spend(4.0) } }
    expect { described_class.in_background { described_class.youtube.spend(40.0) } }
      .to raise_error(described_class::Wait) { |wait| expect(wait.at).to be_within(2.minutes).of(5.minutes.from_now) }
    # Bigger than there's ever room for still gets its turn.
    travel(1.hour)
    described_class.in_background { described_class.youtube.spend(500.0) }
  end

  it "leaves a site alone when it refuses, longer each time, but not somebody pasting a link" do
    refuse = -> { described_class.in_background { described_class.youtube.refused("Sign in to confirm you're not a bot") } }
    expect(&refuse).to raise_error(described_class::Wait)
    expect(described_class.youtube.held_until).to eq(1.hour.from_now)
    # Another that was on its way at the time isn't a second refusal.
    expect(&refuse).to raise_error(described_class::Wait)
    expect(described_class.youtube.held_until).to eq(1.hour.from_now)
    expect(ActivityEntry.where(event: "pace.held").count).to eq(1)

    expect { described_class.in_background { described_class.youtube.spend } }.to raise_error(described_class::Wait)
    expect { described_class.youtube.spend }.not_to raise_error

    travel(61.minutes)
    expect(described_class.youtube.held_until).to be_nil
    expect(&refuse).to raise_error(described_class::Wait)
    expect(described_class.youtube.held_until).to eq(6.hours.from_now)
    travel(3.days)
    expect(&refuse).to raise_error(described_class::Wait)
    expect(described_class.youtube.held_until).to eq(1.hour.from_now)
  end

  it "waits as long as it's told to" do
    described_class.wikimedia.refused("Too many", retry_after: 600)
    expect(described_class.wikimedia.held_until).to eq(10.minutes.from_now)
  end

  it "says in the background only for the block it's given" do
    expect { described_class.in_background { raise "x" } }.to raise_error("x")
    expect(described_class.background).to be_nil
  end

  describe Creators::Wikidata do
    def answer(**with) = stub_request(:get, CreatorHelpers::WIKIDATA).with(query: hash_including({})).to_return(**with)

    it "stops asking when it's told to, for as long as it's told" do
      asked = answer(status: 429, headers: { "Retry-After" => "300" })
      expect { Pace.in_background { described_class.new.namesakes("NL") } }.to raise_error(Pace::Wait) { |wait| expect(wait.at).to eq(300.seconds.from_now) }
      expect { Pace.in_background { described_class.new.namesakes("NL") } }.to raise_error(Pace::Wait)
      # Somebody on the page is told, and Wikidata isn't asked again for them.
      expect { described_class.new.namesakes("NL") }.to raise_error(described_class::Error, /try again in a few minutes/)
      expect(asked).to have_been_requested.once
    end
  end

  describe Youtube::YtDlp do
    def says(error)
      allow(ToolRunner).to receive(:run).and_return(ToolRunner::Result.new(status: 1, stdout: "", stderr: "ERROR: [youtube] x: #{error}\n"))
    end

    it "knows a refusal from a video that won't play, and counts only what's YouTube's" do
      url = Youtube::Urls.video_url("aaaaaaaaaaa")
      says("Private video")
      expect { Pace.in_background { described_class.download(url, []) } }.to raise_error(described_class::Error)
      says("HTTP Error 403: Forbidden")
      expect { Pace.in_background { described_class.download(url, []) } }.to raise_error(described_class::Error)
      expect(Pace.youtube.held_until).to be_nil

      says("Sign in to confirm you’re not a bot. Use --cookies")
      expect { described_class.download(url, []) }.to raise_error(described_class::Error, /not a bot/)
      expect(Pace.youtube.held_until).to be_present
      expect { Pace.in_background { described_class.info("https://www.mlb.com/tv/g1") } }.to raise_error(described_class::Error)
      expect(ToolRunner).to have_received(:run).exactly(4).times
      expect { Pace.in_background { described_class.download(url, []) } }.to raise_error(Pace::Wait)
      expect(ToolRunner).to have_received(:run).exactly(4).times
    end

    it "takes a listing for as many pages as it is, and goes gently through them only in the background" do
      allow(ToolRunner).to receive(:run).and_return(ToolRunner::Result.new(status: 0, stdout: "{}", stderr: ""))
      left = -> { OutsideLimit.find_by!(name: "YouTube").tokens }
      Pace.in_background { described_class.tab_listing(CreatorHelpers::NL, "videos", [ "--playlist-end", "200" ]) }
      expect(left.call).to eq(73.0)
      described_class.tab_listing(CreatorHelpers::NL, "videos")
      expect(left.call).to eq(63.0)
      expect(ToolRunner).to have_received(:run).with(array_including("--sleep-requests"), any_args).once
    end
  end

  describe DownloadVideoJob do
    it "puts a download off without using up its tries, and polls nothing meanwhile" do
      household = Household.create!(name: "H")
      library = Library.create!(household: household, name: "YouTube", kind: "channels", roots: [ Dir.mktmpdir ])
      channel = Channel.create!(household: household, library: library, folder: "TC", title: "TC", youtube_id: CreatorHelpers::NL, tracked: true)
      library.update!(download_root: library.roots.first)
      row = YoutubeDownload.create!(household: household, channel: channel, youtube_id: "aaaaaaaaaaa", attempts: 1)
      allow(ToolRunner).to receive(:run).and_return(ToolRunner::Result.new(status: 1, stdout: "", stderr: "ERROR: HTTP Error 429: Too Many Requests"))
      2.times { described_class.perform_now(row.id) }
      expect(ToolRunner).to have_received(:run).once
      expect(row.reload).to have_attributes(state: "queued", attempts: 1)
      expect(enqueued_jobs.last).to include("job_class" => "DownloadVideoJob")
      expect(enqueued_jobs.last[:at]).to be >= 1.hour.from_now.to_f

      PollChannelJob.perform_now(channel.id)
      expect(ToolRunner).to have_received(:run).once
      expect(channel.reload).to have_attributes(last_polled_at: nil, last_poll_error: nil)
    end
  end
end
