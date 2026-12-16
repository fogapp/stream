# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Media::Relocation do
  before do
    @dirs = [ Dir.mktmpdir("stream-storage"), Dir.mktmpdir("stream-cache") ]
    stub_const("ENV", ENV.to_h.merge("STREAM_STORAGE_DIR" => @dirs.first, "STREAM_CACHE_DIR" => @dirs.last))
  end

  after { FileUtils.rm_rf(@dirs) }

  def put(path, body)
    path.dirname.mkpath
    path.write(body)
    path
  end

  it "carries trailers and trickplay from storage to the cache, whole, and clears what's left" do
    put(Trailer.legacy_root.join("a.mp4"), "trailer a")
    put(Trickplay.legacy_root.join("m1", "3", "sheet-0.webp"), "sheet")
    # Already rendered again in the cache: the cache's copy wins.
    put(Trickplay.legacy_root.join("m2", "1", "sheet-0.webp"), "old")
    put(Trickplay.root.join("m2", "2", "sheet-0.webp"), "new")

    result = described_class.call
    expect(result.moved).to eq(2)
    expect(result.done).to be(true)
    expect(Trailer.root.join("a.mp4").read).to eq("trailer a")
    expect(Trickplay.root.join("m1", "3", "sheet-0.webp").read).to eq("sheet")
    expect(Trickplay.root.join("m2", "2", "sheet-0.webp").read).to eq("new")
    expect(Trickplay.root.join("m2", "1")).not_to exist
    expect(Trailer.legacy_root).not_to exist
    expect(Trickplay.legacy_root).not_to exist
    expect(Trickplay.root.glob(".moving-*")).to be_empty
  end

  it "stops at its budget and finishes on the next run" do
    put(Trailer.legacy_root.join("a.mp4"), "a")
    put(Trailer.legacy_root.join("b.mp4"), "b")
    first = described_class.call(budget: -1.second)
    expect(first.done).to be(false)
    expect(described_class.call.done).to be(true)
    expect(Trailer.root.children.map { |p| p.basename.to_s }.sort).to eq(%w[a.mp4 b.mp4])
  end

  it "clears staging an older release left in storage once it can't be a backup in progress" do
    stale = put(FogBackup::Staging.legacy_root.join("backup", "j1", "artifact.tar"), "old backup")
    File.utime(2.days.ago.to_time, 2.days.ago.to_time, stale)
    fresh = put(FogBackup::Staging.legacy_root.join("backup", "j2", "artifact.tar"), "being downloaded")

    described_class.call
    expect(stale).not_to exist
    expect(fresh).to exist
  end

  it "reads a trailer and a file's sheets from storage until they're carried over" do
    id = SecureRandom.uuid
    trailer = Trailer.new(id: id)
    legacy = put(Trailer.legacy_root.join("#{id}.mp4"), "old place")
    expect(trailer.path).to eq(legacy)
    described_class.call
    expect(trailer.path).to eq(Trailer.root.join("#{id}.mp4"))

    file_id = SecureRandom.uuid
    trickplay = Trickplay.new(media_file_id: file_id)
    put(Trickplay.legacy_root.join(file_id, "1", "sheet-0.webp"), "s")
    expect(trickplay.directory).to eq(Trickplay.legacy_root.join(file_id))
    described_class.call
    expect(trickplay.directory).to eq(Trickplay.root.join(file_id))
  end
end
