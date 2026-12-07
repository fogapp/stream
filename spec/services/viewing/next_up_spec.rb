# typed: false
# frozen_string_literal: true

require "rails_helper"

# The episode to play next in each of several shows (Home's Next up row),
# chosen from a slim read of every episode and handed back whole.
RSpec.describe Viewing::NextUp do
  let(:household) { Household.create!(name: "Family") }
  let(:tv) { create_library(household: household, roots: build_root, kind: "shows", name: "TV") }
  let(:profile) { Profile.create!(household: household, name: "Sam") }

  def show(title, seasons: { 1 => 4 }, specials: 0)
    Show.create!(household: household, library: tv, folder: title, title: title).tap do |series|
      { 0 => specials }.merge(seasons).each do |number, count|
        next if count.zero?

        season = series.seasons.create!(season_number: number)
        (1..count).each do |episode|
          series.episodes.create!(season: season, season_number: number, episode_number: episode, title: "#{title} #{number}x#{episode}",
            overview: "Long synopsis #{episode}").tap do |made|
            made.editions.create!(media_file: MediaFile.create!(household: household, library: tv, path: "/tv/#{SecureRandom.hex(4)}.mkv",
              size: 1, mtime: Time.current, state: "probed", duration_seconds: 1500))
          end
        end
      end
    end
  end

  def episode(series, season, number) = series.episodes.find_by!(season_number: season, episode_number: number)

  def finish(series, season, number)
    WatchState.create!(profile: profile, playable: episode(series, season, number), completed_at: Time.current, last_watched_at: Time.current,
      play_count: 1)
  end

  it "picks per show: the one in progress, else the one after the furthest finished, else the first" do
    fresh = show("Fresh")
    going = show("Going", seasons: { 1 => 3, 2 => 3 })
    midway = show("Midway")
    finish(going, 1, 1)
    finish(going, 2, 1)
    WatchState.create!(profile: profile, playable: episode(midway, 1, 3), position_seconds: 400, duration_seconds: 1500, last_watched_at: Time.current)

    picks = described_class.for_shows([ fresh, going, midway ], profile)

    expect(picks.transform_values { |pick| pick&.episode&.title }).to eq(
      fresh.id => "Fresh 1x1", going.id => "Going 2x2", midway.id => "Midway 1x3"
    )
    expect(picks.transform_values { |pick| pick&.started_show }).to eq(fresh.id => false, going.id => true, midway.id => true)
    expect(picks.fetch(midway.id).state.position_seconds).to eq(400)
  end

  it "offers specials only when nothing else is left, and nothing once every episode is finished" do
    done = show("Done", seasons: { 1 => 2 }, specials: 1)
    finish(done, 1, 1)
    finish(done, 1, 2)
    expect(described_class.for_shows([ done ], profile).fetch(done.id)).to be_nil

    first_watch = show("Specials", seasons: { 1 => 1 }, specials: 1)
    expect(described_class.for_shows([ first_watch ], profile).fetch(first_watch.id).episode.title).to eq("Specials 1x1")
  end

  it "hands back whole episodes that know their show, in a fixed number of queries however many episodes there are" do
    long = show("Long", seasons: { 1 => 3 })
    finish(long, 1, 1)
    small = count_queries { described_class.for_shows([ long ], profile) }
    season = long.seasons.first
    (4..30).each do |number|
      long.episodes.create!(season: season, season_number: 1, episode_number: number, title: "Long 1x#{number}").editions
        .create!(media_file: MediaFile.create!(household: household, library: tv, path: "/tv/#{number}.mkv", size: 1, mtime: Time.current,
          state: "probed", duration_seconds: 1500))
    end

    picks = nil
    large = count_queries { picks = described_class.for_shows([ long ], profile) }
    pick = picks.fetch(long.id)

    expect(large.size).to eq(small.size)
    # Every episode is read for choosing only; just the pick is read whole.
    expect(large.grep(/SELECT "episodes"\.\* .*"show_id"/)).to be_empty
    expect(pick.episode.overview).to eq("Long synopsis 2")
    expect(count_queries { pick.episode.show.title }).to be_empty
  end
end
