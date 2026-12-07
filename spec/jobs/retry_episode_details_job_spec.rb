# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe RetryEpisodeDetailsJob do
  let(:household) { Household.create!(name: "H") }
  let(:library) { create_library(household: household, roots: build_root, kind: "shows") }
  let(:show) do
    Show.create!(household: household, library: library, folder: "Last Week Tonight", title: "Last Week Tonight", tmdb_id: 60_694,
      match_state: "matched")
  end
  let(:season) { show.seasons.create!(season_number: 12) }

  # An episode whose file arrived `arrived` ago.
  def episode(number, arrived:, of: show, in_season: season, **details)
    of.episodes.create!(season: in_season, season_number: in_season.season_number, episode_number: number, **details).tap do |row|
      file = MediaFile.create!(household: household, library: library, path: "/x/#{SecureRandom.hex(4)}.mkv", size: 1,
        mtime: Time.current, state: "probed")
      Edition.create!(media_file: file, playable: row, created_at: arrived.ago)
    end
  end

  def full = { tmdb_id: rand(1..999_999), title: "Written up", overview: "All there.", still_path: "/s.jpg" }

  it "asks again for a season whose episode arrived before TMDB had it, once per season" do
    bare = episode(30, arrived: 90.minutes)
    episode(31, arrived: 100.minutes, tmdb_id: 7, title: "Episode 31")

    expect { described_class.perform_now }.to have_enqueued_job(RefreshMetadataJob).exactly(:once)
    expect(RefreshMetadataJob).to have_been_enqueued.with("Episode", satisfy { |id| show.episodes.exists?(id: id) })
    expect(described_class.due.pluck(:id)).to include(bare.id)
  end

  it "waits longer between looks, and stops after the last one" do
    episode(1, arrived: 30.minutes)                # not yet an hour
    episode(2, arrived: 2.hours, in_season: show.seasons.create!(season_number: 2))  # between the 1 and 3 hour looks
    late = episode(3, arrived: 7.days + 20.minutes, in_season: show.seasons.create!(season_number: 3))
    episode(4, arrived: 20.days, in_season: show.seasons.create!(season_number: 4))

    expect(described_class.due.pluck(:id)).to eq([ late.id ])
  end

  it "leaves alone what's written up, what has no file, and shows that aren't matched" do
    episode(1, arrived: 90.minutes, **full)
    show.episodes.create!(season: season, season_number: 12, episode_number: 2)
    unmatched = Show.create!(household: household, library: library, folder: "Home", title: "Home")
    episode(1, arrived: 90.minutes, of: unmatched, in_season: unmatched.seasons.create!(season_number: 1))

    expect { described_class.perform_now }.not_to have_enqueued_job(RefreshMetadataJob)
  end

  it "fills the episode in once TMDB has it" do
    configure_tmdb(household)
    bare = episode(30, arrived: 90.minutes)
    stub_tmdb("/tv/60694/season/12", tmdb_season(12, { 30 => "Tariffs" }))

    perform_enqueued_jobs(only: RefreshMetadataJob) { described_class.perform_now }

    expect(bare.reload).to have_attributes(title: "Tariffs", tmdb_id: 1230)
  end
end
