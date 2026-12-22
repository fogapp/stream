# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Libraries::Walker do
  let(:root) { Dir.mktmpdir("walker") }

  after { FileUtils.rm_rf(root) }

  def touch(relative)
    path = File.join(root, relative)
    FileUtils.mkdir_p(File.dirname(path))
    File.write(path, "x")
    path
  end

  def walk(walker)
    found = []
    walker.each_file { |path, _info| found << path.delete_prefix("#{root}/") }
    found
  end

  let(:ignore) { ->(name) { Libraries::Scanner::IGNORED_EXTENSIONS.include?(File.extname(name).downcase) } }

  it "finds every file in path order, a folder's entries looked up a few at a time" do
    names = (1..20).map { |i| format("Show/Season 01/E%02d.mkv", i) }
    names.each { |name| touch(name) }
    touch("Movie (2001)/Movie.mkv")

    found = walk(described_class.new(root, skip: ->(_) { false }))

    expect(found).to eq([ "Movie (2001)/Movie.mkv", *names ])
  end

  it "never looks up a name that can only be a file nobody wants" do
    touch("Heat (1995)/Heat.mkv")
    touch("Heat (1995)/Heat.en.srt")
    touch("Heat (1995)/poster.jpg")
    touch("Heat (1995)/movie.nfo")
    touch("Show.Name.2019/E01.mkv")
    looked = []
    allow(File).to receive(:lstat).and_wrap_original do |original, path|
      looked << File.basename(path)
      original.call(path)
    end

    found = walk(described_class.new(root, skip: ->(_) { false }, ignore: ignore))

    expect(found).to eq([ "Heat (1995)/Heat.en.srt", "Heat (1995)/Heat.mkv", "Show.Name.2019/E01.mkv" ])
    expect(looked).not_to include("poster.jpg", "movie.nfo")
    expect(looked).to include("Show.Name.2019")
  end

  it "still tells what couldn't be read from what went away, looked up in parallel" do
    touch("A/one.mkv")
    touch("B/two.mkv")
    touch("C/three.mkv")
    allow(File).to receive(:lstat).and_wrap_original do |original, path|
      case File.basename(path)
      when "one.mkv" then raise Errno::EIO
      when "two.mkv" then raise Errno::ENOENT
      else original.call(path)
      end
    end
    walker = described_class.new(root, skip: ->(_) { false })

    expect(walk(walker)).to eq([ "C/three.mkv" ])
    expect(walker.unread).to eq([ File.join(root, "A/one.mkv") ])
    expect(walker.vanished?).to be(true)
  end

  it "overlaps the share's round trips instead of taking them one after another" do
    40.times { |i| touch(format("Season/E%02d.mkv", i)) }
    allow(File).to receive(:lstat).and_wrap_original do |original, path|
      sleep 0.02
      original.call(path)
    end

    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    expect(walk(described_class.new(root, skip: ->(_) { false })).size).to eq(40)
    took = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started

    # 41 lookups at 20 ms each one after another is 0.82 s.
    expect(took).to be < 0.4
  end

  it "lists a folder's subfolders a few at a time too" do
    40.times { |i| touch(format("Show %02d/E01.mkv", i)) }
    allow(Dir).to receive(:children).and_wrap_original do |original, path|
      sleep 0.02
      original.call(path)
    end

    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    expect(walk(described_class.new(root, skip: ->(_) { false })).size).to eq(40)
    took = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started

    # 41 listings at 20 ms each one after another is 0.82 s.
    expect(took).to be < 0.4
  end

  it "neither lists a folder it skips nor follows a link to one" do
    touch("Show/E01.mkv")
    touch("@eaDir/thumb.mkv")
    File.symlink(File.join(root, "Show"), File.join(root, "Again"))
    listed = []
    allow(Dir).to receive(:children).and_wrap_original do |original, path|
      listed << File.basename(path)
      original.call(path)
    end

    found = walk(described_class.new(root, skip: ->(name) { name == "@eaDir" }))

    expect(found).to eq([ "Show/E01.mkv" ])
    expect(listed).not_to include("@eaDir", "Again")
  end
end
