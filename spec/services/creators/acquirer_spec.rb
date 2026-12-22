# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Creators::Acquirer do
  include RequestHelpers

  let(:household) { create_household }
  let(:root) { build_root }
  let!(:library) { create_library(household: household, roots: root, kind: "channels", name: "YouTube").tap { |made| made.update!(download_root: root) } }
  let(:creator) { Creator.create!(household: household, name: "Northernlion", created_at: 10.days.ago, disk_budget_gb: 1) }
  let(:own) { found("Northernlion", CreatorHelpers::NL, role: "official", rule: "get") }
  let(:clips) { found("The Library", FakeYoutube::FAN, role: "clips", rule: "ask") }

  def found(title, youtube_id, **given) = creator.channels.create!(household: household, title: title, youtube_id: youtube_id, **given)

  def video(id, on: own, **given)
    creator.videos.create!(household: household, creator_channel: on, youtube_id: id.ljust(11, "0"), title: id, role: "official", score: 1.0, duration: 600, published_at: 1.day.ago, **given)
  end

  def queued = YoutubeDownload.where(state: "queued").order(:created_at).map { |row| row.youtube_id.delete_suffix("0" * (11 - row.title.length)) }

  # One already fetched for them, on disk and in the library.
  def fetched(id, bytes:, watched: nil, by: nil, source: "creator", **given)
    channel = Channel.find_or_create_by!(household: household, library: library, folder: "NL") { |made| made.title = "NL"; made.youtube_id = CreatorHelpers::NL }
    path = File.join(root, "NL", "#{id}.mp4")
    FileUtils.mkdir_p(File.dirname(path))
    File.write(path, "x")
    row = YoutubeDownload.create!(household: household, channel: channel, creator: creator, source: source, youtube_id: id.ljust(11, "0"), title: id, state: "done", path: path, bytes: bytes, **given)
    here = Video.create!(household: household, library: library, channel: channel, title: id, source: "youtube", youtube_id: row.youtube_id)
    WatchState.create!(profile: by || profile, playable: here, position_seconds: watched ? 0 : 30, completed_at: watched) if watched || by
    row
  end

  let(:profile) { Profile.create!(household: household, name: "One") }

  it "queues what's sure and new on included channels, and never a full stream" do
    video("new")
    video("old", published_at: 1.month.ago)
    video("stream", role: "full_stream", duration: 20_000)
    video("unsure", score: 0.7)
    video("nolength", duration: nil)
    video("short", short: true)
    video("aside", ignored: true)
    video("clip", on: clips, role: "clips")
    expect(described_class.new(creator).call).to eq(1)

    row = YoutubeDownload.sole
    expect(row).to have_attributes(title: "new", creator_id: creator.id, source: "creator", by_hand: false, kept: false, polled: false)
    expect(row.channel).to have_attributes(title: "Northernlion", tracked: false, for_creator: true)
    expect(enqueued_jobs.map { |job| job["job_class"] }).to include("DownloadVideoJob")
    expect { described_class.new(creator).call }.not_to change(YoutubeDownload, :count)

    creator.update!(get_shorts: true)
    described_class.new(creator).call
    expect(queued).to eq(%w[new short])
  end

  it "goes back as far as an included channel was asked to, and says beforehand what that takes" do
    video("week", on: clips, role: "clips", published_at: 7.days.ago)
    video("spring", on: clips, role: "clips", published_at: 200.days.ago)
    video("years", on: clips, role: "clips", published_at: 3.years.ago)
    choices = described_class.new(creator).choices([ clips.id ])
    expect(choices.map { |choice| choice.values_at(:since, :videos) }).to eq([ [ "new", 0 ], [ "month", 1 ], [ "year", 2 ], [ "all", 3 ] ])
    expect(choices.last[:bytes]).to eq(1800 * Creators::Budget::USUAL_RATE)

    clips.update!(rule: "get", get_since: described_class.since("year"))
    described_class.new(creator).call
    expect(queued).to eq(%w[week spring])
  end

  it "leaves a followed channel to its own rules, but fetches what's picked there" do
    Channel.create!(household: household, library: library, folder: "NL", title: "NL", youtube_id: CreatorHelpers::NL, tracked: true)
    video("new")
    chosen = video("picked", role: "full_stream", duration: 11_000, score: 0.6, published_at: 2.years.ago)
    creator.update!(disk_budget_gb: 100)
    chosen.update!(picked_at: Time.current)
    described_class.new(creator).call
    expect(YoutubeDownload.sole).to have_attributes(title: "picked", by_hand: true)
    expect(YoutubeDownload.sole.channel).to have_attributes(tracked: true, for_creator: false)
    expect(chosen.reload.picked_at).to be_nil
  end

  it "does nothing until there's a folder to download to" do
    library.update!(download_root: nil)
    video("new").update!(picked_at: Time.current)
    expect(described_class.new(creator).call).to eq(0)
    expect(YoutubeDownload.count).to eq(0)
    expect(creator.videos.sole.picked_at).to be_present
  end

  # These put the files there that Stream is then asked to look after.
  describe "the disk budget", :changes_library_root do
    # A ten-minute video is about 198 MB.
    it "makes room with what was watched longest ago, and only as much as it takes" do
      recent = fetched("recent", bytes: 300_000_000, watched: 1.day.ago)
      oldest = fetched("oldest", bytes: 300_000_000, watched: 9.days.ago)
      fetched("unwatched", bytes: 300_000_000)
      video("new")
      described_class.new(creator).call

      expect(oldest.reload.state).to eq("removed")
      expect(File.exist?(oldest.path)).to be(false)
      expect(recent.reload.state).to eq("done")
      expect(File.exist?(recent.path)).to be(true)
      expect(queued).to eq(%w[new])
      expect(enqueued_jobs.map { |job| job["job_class"] }).to include("ScanLibraryJob")
    end

    it "waits, deleting nothing, when what's watched isn't enough" do
      other = Profile.create!(household: household, name: "Two")
      kept = [ fetched("small", bytes: 1_000_000, watched: 9.days.ago), fetched("kept", bytes: 300_000_000, watched: 9.days.ago, kept: true),
               fetched("unwatched", bytes: 300_000_000), fetched("halfway", bytes: 300_000_000, watched: 9.days.ago) ]
      WatchState.create!(profile: other, playable: Video.find_by!(title: "halfway"), position_seconds: 50)
      video("new")
      expect(described_class.new(creator).call).to eq(0)
      expect(kept.map { |row| row.reload.state }.uniq).to eq(%w[done])
      expect(Creators::Results.new(creator).disk).to include(waiting: 1, used: 901_000_000, limit: Creators::Budget::GIGABYTE, folder: true)
    end

    it "counts what's on its way" do
      6.times { |i| video("video#{i}", published_at: i.hours.ago) }
      described_class.new(creator).call
      expect(queued).to eq(%w[video0 video1 video2 video3 video4])
    end

    it "never touches the channel's own downloads, and trims when it's lowered" do
      followed = fetched("followed", bytes: 900_000_000, watched: 9.days.ago, source: "channel")
      watched = fetched("watched", bytes: 1_200_000_000, watched: 9.days.ago)
      described_class.new(creator).call
      expect(followed.reload.state).to eq("done")
      expect(watched.reload.state).to eq("removed")
    end

    it "learns how big a video is from the ones here" do
      5.times { |i| fetched("had#{i}", bytes: 60_000_000) && video("had#{i}") }
      expect(Creators::Budget.new(creator).estimate(100.0)).to eq(10_000_000)
    end
  end
end
