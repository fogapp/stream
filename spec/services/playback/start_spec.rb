# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Playback::Start do
  let(:household) { Household.create!(name: "Start") }
  let(:films) { create_library(household: household, roots: build_root, name: "Films") }
  let(:film) { Movie.create!(household: household, library: films, title: "Heat", content_rating: "PG") }
  let(:client) do
    capabilities = Playback::Capabilities.from_json("hls" => "mse", "video" => %w[h264], "audio" => %w[aac], "containers" => %w[mp4],
      "max_audio_channels" => 2)
    described_class::Client.new(capabilities: capabilities, device_name: "Chrome", client_class: "chrome", audio_index: nil, burn_subtitle: nil)
  end

  def twin(name, created_at)
    MediaFile.create!(household: household, library: films, path: File.join(films.roots.first, name), size: 1_000, mtime: Time.current,
      state: "probed", container: "mov,mp4,m4a,3gp,3g2,mj2", duration_seconds: 60, created_at: created_at).tap do |file|
      file.media_streams.create!(index: 0, kind: "video", codec: "h264", height: 1080, width: 1920)
      file.media_streams.create!(index: 1, kind: "audio", codec: "aac", channels: 2)
      film.editions.create!(media_file: file)
    end
  end

  # The rows come back in whatever order Postgres has them; a press that
  # picked another twin each time warmed nothing for the next.
  it "picks the same one of identical versions whatever order they're read in" do
    older = twin("Heat a.mp4", 2.days.ago)
    newer = twin("Heat b.mp4", 1.day.ago)
    files = MediaFile.where(id: [ older.id, newer.id ]).includes(:media_streams, :optimized_version).to_a

    picks = [ files, files.reverse ].map do |order|
      allow(film).to receive_message_chain(:media_files, :playable, :includes, :to_a).and_return(order)
      described_class.choose(film, client, 2160, wanted: nil)&.first
    end

    expect(picks).to eq([ older, older ])
  end
end
