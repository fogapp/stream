# typed: false
# frozen_string_literal: true

require "rails_helper"

# Marking many watched at once leaves exactly the states marking each one
# would, in a fixed number of statements however many there are.
RSpec.describe Playback::Progress do
  include ActiveSupport::Testing::TimeHelpers

  let(:household) { Household.create!(name: "Family") }
  let(:tube) { create_library(household: household, roots: build_root, kind: "channels", name: "YouTube") }
  let(:channel) { Channel.create!(household: household, library: tube, folder: "TC", title: "Technology Connections") }
  let!(:profile) { Profile.create!(household: household, name: "Sam") }

  def videos(count) = (1..count).map { |n| Video.create!(household: household, library: tube, channel: channel, title: "V#{n}", source: "folder") }

  # Fresh, finished twice, half-way and hidden from Continue, and unwatched
  # but played once: every state `mark` treats differently.
  def seed(list)
    fresh, done, partway, played = list
    WatchState.create!(profile: profile, playable: done, completed_at: 2.days.ago, last_watched_at: 2.days.ago, play_count: 2)
    WatchState.create!(profile: profile, playable: partway, position_seconds: 300, last_watched_at: 1.day.ago, hidden_from_continue: true,
      play_count: 0)
    WatchState.create!(profile: profile, playable: played, play_count: 1)
    fresh
  end

  def states(list)
    WatchState.where(profile: profile, playable: list).to_h do |state|
      [ list.index { |video| video.id == state.playable_id },
        state.attributes.slice("play_count", "completed_at", "position_seconds", "hidden_from_continue", "last_watched_at") ]
    end
  end

  [ true, false ].each do |flag|
    it "leaves the states marking each one would (watched: #{flag})" do
      freeze_time do
        one_by_one = videos(4).tap { |list| seed(list) }
        all_at_once = videos(4).tap { |list| seed(list) }

        one_by_one.each { |video| described_class.mark(profile, video, watched: flag) }
        described_class.mark_all(profile, all_at_once, watched: flag)

        expect(states(all_at_once)).to eq(states(one_by_one))
      end
    end
  end

  it "takes the same number of statements for forty as for four" do
    few = videos(4)
    many = videos(40)
    small = count_queries { described_class.mark_all(profile, few, watched: true) }
    large = count_queries { described_class.mark_all(profile, many, watched: true) }

    expect(large.size).to eq(small.size)
    expect(WatchState.where(profile: profile).where.not(completed_at: nil).count).to eq(44)
  end
end
