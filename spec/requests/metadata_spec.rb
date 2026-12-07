# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe "Metadata editing", type: :request do
  let(:household) { create_household }
  let(:admin) { create_user(household: household, role: "admin") }
  let(:library) { create_library(household: household, roots: build_root) }
  let(:movie) do
    Movie.create!(household: household, library: library, title: "Heat", year: 1995, tmdb_id: 949, match_state: "matched",
      overview: "From TMDB.", genres: %w[Crime])
  end

  it "saves what changed and locks just those fields, so a refresh leaves them be" do
    patch "/api/v1/metadata/movie/#{movie.id}", params: { changes: { title: "Heat (Director's Cut)", overview: "From TMDB.",
      genres: "Crime, Thriller", year: "1995" } }, headers: auth_headers(admin), as: :json

    expect(response).to have_http_status(:ok)
    expect(json).to include("title" => "Heat (Director's Cut)", "genres" => %w[Crime Thriller], "locked_fields" => %w[genres title])

    Catalog::Metadata.apply_movie(movie.reload, tmdb_movie(id: 949, title: "Heat", date: "1995-12-15"))
    expect(movie.reload).to have_attributes(title: "Heat (Director's Cut)", genres: %w[Crime Thriller], overview: "About Heat.")
  end

  it "hands an unlocked field back to TMDB and refreshes" do
    movie.update!(title: "Mine", locked_fields: %w[title])
    configure_tmdb(household)
    stub_tmdb("/movie/949", tmdb_movie(id: 949, title: "Heat", date: "1995-12-15"))

    perform_enqueued_jobs(only: RefreshMetadataJob) do
      patch "/api/v1/metadata/movie/#{movie.id}", params: { unlock: [ "title" ] }, headers: auth_headers(admin), as: :json
    end

    expect(movie.reload).to have_attributes(title: "Heat", locked_fields: [])
  end

  it "edits an episode, and says what's wrong with a bad date" do
    show = Show.create!(household: household, library: library, folder: "Severance", title: "Severance")
    episode = show.episodes.create!(season: show.seasons.create!(season_number: 1), season_number: 1, episode_number: 1)

    patch "/api/v1/metadata/episode/#{episode.id}", params: { changes: { title: "Good News About Hell", air_date: "2022-02-18" } },
      headers: auth_headers(admin), as: :json
    expect(json).to include("title" => "Good News About Hell", "air_date" => "2022-02-18", "locked_fields" => %w[air_date title])

    patch "/api/v1/metadata/episode/#{episode.id}", params: { changes: { air_date: "someday" } }, headers: auth_headers(admin), as: :json
    expect(response).to have_http_status(:unprocessable_content)
    expect(json["errors"].first).to include("date")
  end

  describe "a refresh from TMDB" do
    it "asks again for a show and the seasons it has, keeping what's locked" do
      configure_tmdb(household)
      show = Show.create!(household: household, library: library, folder: "Severance", title: "Mine", tmdb_id: 95_396,
        match_state: "matched", locked_fields: %w[title])
      episode = show.episodes.create!(season: show.seasons.create!(season_number: 1), season_number: 1, episode_number: 1, title: "Old")
      stub_tmdb("/tv/95396", tmdb_show(id: 95_396, name: "Severance", date: "2022-02-18"))
      stub_tmdb("/tv/95396/season/1", tmdb_season(1, [ [ 1, "Good News About Hell" ] ]))

      perform_enqueued_jobs(only: RefreshMetadataJob) do
        post "/api/v1/metadata/show/#{show.id}/refresh", headers: auth_headers(admin), as: :json
      end

      expect(response).to have_http_status(:accepted)
      expect(show.reload).to have_attributes(title: "Mine", overview: "About Severance.")
      expect(episode.reload.title).to eq("Good News About Hell")
    end

    it "refreshes an episode through its season" do
      configure_tmdb(household)
      show = Show.create!(household: household, library: library, folder: "Severance", title: "Severance", tmdb_id: 95_396,
        match_state: "matched")
      episode = show.episodes.create!(season: show.seasons.create!(season_number: 1), season_number: 1, episode_number: 1, title: "Old")
      stub_tmdb("/tv/95396/season/1", tmdb_season(1, [ [ 1, "Good News About Hell" ] ]))

      perform_enqueued_jobs(only: RefreshMetadataJob) do
        post "/api/v1/metadata/episode/#{episode.id}/refresh", headers: auth_headers(admin), as: :json
      end

      expect(episode.reload.title).to eq("Good News About Hell")
    end

    it "carries on past a season TMDB doesn't know, and says so" do
      configure_tmdb(household)
      show = Show.create!(household: household, library: library, folder: "Severance", title: "Severance", tmdb_id: 95_396,
        match_state: "matched")
      show.seasons.create!(season_number: 0)
      episode = show.episodes.create!(season: show.seasons.create!(season_number: 1), season_number: 1, episode_number: 1, title: "Old")
      stub_tmdb("/tv/95396", tmdb_show(id: 95_396, name: "Severance", date: "2022-02-18"))
      stub_request(:get, %r{api.themoviedb.org/3/tv/95396/season/0}).to_return(status: 404, body: "{}")
      stub_tmdb("/tv/95396/season/1", tmdb_season(1, [ [ 1, "Good News About Hell" ] ]))

      RefreshMetadataJob.perform_now("Show", show.id, seasons: true)

      expect(episode.reload.title).to eq("Good News About Hell")
      expect(ActivityEntry.where(event: "metadata.refresh_failed").count).to eq(1)
    end

    it "says why not when the title isn't matched, or there's no TMDB key" do
      post "/api/v1/metadata/movie/#{movie.id}/refresh", headers: auth_headers(admin), as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(json["errors"].first).to include("TMDB key")

      configure_tmdb(household)
      movie.update!(tmdb_id: nil, match_state: "unmatched")
      post "/api/v1/metadata/movie/#{movie.id}/refresh", headers: auth_headers(admin), as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(json["errors"].first).to include("matched")
      expect(RefreshMetadataJob).not_to have_been_enqueued
    end

    it "is for admins only" do
      post "/api/v1/metadata/movie/#{movie.id}/refresh", headers: auth_headers(create_user(household: household)), as: :json
      expect(response).to have_http_status(:forbidden)
    end
  end

  it "is for admins only" do
    patch "/api/v1/metadata/movie/#{movie.id}", params: { changes: { title: "x" } }, headers: auth_headers(create_user(household: household)),
      as: :json
    expect(response).to have_http_status(:forbidden)
  end
end
