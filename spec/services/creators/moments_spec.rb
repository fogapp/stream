# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Creators::Moments do
  include RequestHelpers

  let(:household) { create_household }
  let(:creator) { Creator.create!(household: household, name: "Northernlion", created_at: 30.days.ago) }
  let(:own) { channel("Northernlion", "official", rule: "get") }
  let(:bentz) { channel("bentz", "clips", rule: "get") }
  let(:library) { channel("The Library", "clips", rule: "get") }

  def channel(title, role, **given) = creator.channels.create!(household: household, title: title, youtube_id: "UC#{title.parameterize}", role: role, **given)

  def video(on, title, id: title.parameterize.first(11), **given)
    creator.videos.create!(household: household, creator_channel: on, youtube_id: id, title: title, role: on.role, score: 0.95, duration: 700, published_at: 2.days.ago, **given)
  end

  # So a word two titles share is as rare as it would be.
  def others = 40.times { |n| video(own, "Something entirely different #{("a".ord + (n % 26)).chr * 4}#{n}", id: "other#{n}") }

  def grouped
    Creators::Moments.new(creator).call
    creator.videos.reload.where.not(moment: nil).group_by(&:moment).values.map { |same| same.map(&:title).sort }
  end

  describe Creators::StreamDate do
    it "reads the day of the stream however it's written, and no other date" do
      on = ->(title, description = nil, posted = Date.new(2026, 12, 22)) { described_class.of(title, description, posted) }
      expect(on.call("a", "Stream date: 12-21-2026")).to eq(Date.new(2026, 12, 21))
      expect(on.call("a", "Streamed on 21/12/2026")).to eq(Date.new(2026, 12, 21))
      expect(on.call("a", "streamed on: 5 nov 26")).to eq(Date.new(2026, 11, 5))
      expect(on.call("a", "This video came from my stream on December 14th")).to eq(Date.new(2026, 12, 14))
      expect(on.call("a", "From NL's Dec 28 stream", Date.new(2026, 1, 3))).to eq(Date.new(2025, 12, 28))
      expect(on.call("report card day - Bits and Banter [12/16/2026]")).to eq(Date.new(2026, 12, 16))
      expect(on.call("Best of April 2026")).to be_nil
      expect(on.call("a", "On tour from 12/20/2026\nStream every day")).to be_nil
      expect(on.call("a", "Stream date: 14-15-2026")).to be_nil
    end
  end

  it "groups what two channels cut from one stream, going by day and title" do
    others
    video(bentz, "They Made British Krillion", description: "Stream date: 12-3-2026", published_at: Time.zone.local(2026, 12, 3))
    video(library, "The British Krillion", description: "streamed on: 3 dec 26", published_at: Time.zone.local(2026, 12, 9))
    expect(grouped).to eq([ [ "The British Krillion", "They Made British Krillion" ] ])
    expect(creator.videos.where.not(moment: nil).pluck(:moment_by, :stream_on).uniq).to eq([ [ "title", Date.new(2026, 12, 3) ] ])
  end

  it "doesn't take a game, a series, another day or a best-of for the same moment" do
    others
    video(own, "Dearly beloved (Towers of Babble)")
    video(own, "Can you feel the aura? (Towers of Babble)")
    video(bentz, "The Towers of Babble God Run")
    video(library, "Towers of Babble again")
    video(bentz, "Weird Steve Buscemi tank advert", description: "Stream date: 12-3-2026", published_at: Time.zone.local(2026, 12, 4))
    video(library, "Steve Buscemi tank advert", description: "Stream date: 12-9-2026", published_at: Time.zone.local(2026, 12, 9))
    video(bentz, "Minecraft Megalopolis")
    video(library, "Minecraft Megalopolis and since", id: "longer", duration: 9000)
    expect(grouped).to eq([])
  end

  it "keeps a preferred editor's, then their own channel's, and says no to nothing that's been picked" do
    others
    first = video(bentz, "Minecraft Megalopolis tour", duration: 600)
    second = video(library, "Tour of Minecraft Megalopolis", duration: 900)
    described_class.new(creator).call
    acquirer = Creators::Acquirer.new(creator)
    coming = -> { acquirer.automatic.where(creator_channel: [ bentz, library ]).to_a }
    expect(coming.call).to eq([ second ])
    bentz.update!(preferred: true)
    expect(coming.call).to eq([ first ])

    # One's on its way: the other needn't be.
    YoutubeDownload.create!(household: household, creator: creator, channel: Channel.create!(household: household, library: create_library(household: household, roots: build_root, kind: "channels"), folder: "x", title: "x"),
      youtube_id: second.youtube_id, title: "x", source: "creator", state: "queued")
    expect(coming.call).to eq([])
    YoutubeDownload.sole.update!(state: "removed")
    expect(coming.call).to eq([ first ])
    CreatorVerdict.create!(household: household, creator: creator, youtube_id: second.youtube_id, title: "x", reason: "not_my_thing", match_said: 0.9)
    expect(coming.call).to eq([])
    expect(creator.videos.where(youtube_id: first.youtube_id).sole).to be_present
  end

  describe Creators::Sound do
    let(:roots) { build_root }
    let(:shelf) { create_library(household: household, roots: roots, kind: "channels", name: "YouTube") }
    let(:random) { Random.new(4) }

    before { allow(Markers::Fingerprinter).to receive(:available?).and_return(true) }

    def points(seconds) = Array.new((seconds / Markers::Matcher::SECONDS_PER_POINT).round) { random.rand(-(2**31)...(2**31)) }

    # In the library, with this for its sound.
    def here(found, sound)
      place = Channel.find_or_create_by!(household: household, library: shelf, folder: found.creator_channel.title) { |made| made.title = made.folder }
      file = MediaFile.create!(household: household, library: shelf, path: "/yt/#{found.youtube_id}.mp4", size: 1, mtime: Time.current, state: "probed", duration_seconds: found.duration)
      AudioFingerprint.create!(media_file: file, segment: "whole", offset_seconds: 0, points: sound) if sound
      Video.create!(household: household, library: shelf, channel: place, title: found.title, source: "youtube", youtube_id: found.youtube_id).tap { |made| made.editions.create!(media_file: file) }
    end

    it "hears the same moment under different titles, once, and shows one of them to watch" do
      moment = points(300)
      one = video(bentz, "He is so mad", duration: 300)
      other = video(library, "Actual title", duration: 220)
      video(own, "Nothing to do with it", duration: 200).then { |found| here(found, points(200)) }
      here(one, moment)
      # Their own opening, then what they kept of it.
      here(other, points(20) + moment[200..900] + moment[1200..1900])

      expect(described_class.new(creator).call).to eq(3)
      expect(creator.videos.where(moment_by: "sound").pluck(:youtube_id)).to contain_exactly(one.youtube_id, other.youtube_id)
      expect(CreatorComparison.where(same: true).sole.shared).to be > 0.7
      expect(described_class.new(creator).call).to eq(0)

      profile = Profile.create!(household: household, name: "One")
      titles = -> { Creators::Feed.videos([ creator.id ]).pluck(:title) }
      expect(titles.call).to contain_exactly("He is so mad", "Nothing to do with it")
      expect(Creators::Feed.counts(profile, [ creator ]).fetch(creator.id)).to include(videos: 2, unwatched: 2)
      library.update!(preferred: true)
      expect(titles.call).to contain_exactly("Actual title", "Nothing to do with it")
    end

    it "takes back what titles got wrong" do
      others
      one = video(bentz, "Minecraft Megalopolis tour")
      other = video(library, "Tour of Minecraft Megalopolis")
      expect(grouped.size).to eq(1)
      here(one, points(300))
      here(other, points(300))
      described_class.new(creator).call
      expect(grouped).to eq([])
    end

    it "says on the file that it couldn't be read, and goes on with the rest" do
      one = video(bentz, "One")
      other = video(library, "Two")
      here(one, points(60))
      file = here(other, nil).media_files.sole
      file.media_streams.create!(index: 1, kind: "audio", codec: "aac")
      allow(ToolRunner).to receive(:run_advancing).and_return(instance_double(ToolRunner::Result, success?: false, stderr: "Input/output error\n"))
      expect(described_class.new(creator).call).to eq(0)
      expect(AnalysisRun.find_by!(media_file: file, step: "sound_print")).to have_attributes(status: "failed", consecutive_failures: 1)
    end

    it "compares again when someone reruns the step" do
      one = video(bentz, "One")
      made = here(one, points(60))
      CreatorComparison.create!(household: household, creator: creator, one: one.youtube_id, other: "zzzzzzzzzzz", shared: 0.9, same: true)
      Analysis::Rerun.call(made.media_files.sole, AnalysisRun::Step::SoundPrint)
      expect([ CreatorComparison.count, AudioFingerprint.count ]).to eq([ 0, 0 ])
      expect(CompareCreatorVideosJob).to have_been_enqueued.with(creator.id)
    end

    it "stands down without the tool, with nothing marked failed" do
      allow(Markers::Fingerprinter).to receive(:available?).and_return(false)
      expect { CompareCreatorVideosJob.perform_now(creator.id) }.not_to raise_error
      expect(AnalysisRun.count).to eq(0)
    end
  end
end
