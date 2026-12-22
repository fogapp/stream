# typed: strict
# frozen_string_literal: true

module Creators
  # Whether two channels' videos are the same moment, by their sound
  # (PROPOSAL §5.6): Chromaprint fingerprints of the files in the library,
  # as DetectMarkersJob compares a season's episodes. Cuts, a voice over
  # music and another encoding leave most of it in place.
  class Sound
    extend T::Sig

    # Two seconds the same by chance happen; this much of the shorter one,
    # and this long, don't.
    SAME = 0.4
    LEAST = 15.0
    # A stretch worth counting, and how many shifts to look at: every cut
    # an editor made moves the rest.
    STRETCH = 4.0
    SHIFTS = 60
    # Files read in one run. The rest wait for the next.
    MOST_READ = 40

    sig { params(creator: Creator, hold: T.nilable(ToolRunner::Hold)).void }
    def initialize(creator, hold: nil)
      @creator = creator
      @hold = hold
      @prints = T.let({}, T::Hash[String, T.nilable(T::Array[Integer])])
      @indexes = T.let({}, T::Hash[String, Markers::Matcher::Index])
      @read = T.let(0, Integer)
    end

    # How many pairs were compared.
    sig { returns(Integer) }
    def call
      raise Markers::Fingerprinter::Unavailable, "this ffmpeg has no chromaprint muxer" unless Markers::Fingerprinter.available?

      files = here
      count = pairs(files).count do |one, other|
        a = print(files.fetch(one.youtube_id))
        b = print(files.fetch(other.youtube_id))
        next false if a.nil? || b.nil?

        write(one, other, a, b)
        true
      end
      Moments.new(@creator).call if count.positive?
      count
    end

    # It stopped at its share, with more to read.
    sig { returns(T::Boolean) }
    def unfinished? = @read >= MOST_READ

    # The share of the shorter that's in the longer, and how long that is.
    sig { params(one: T::Array[Integer], other: T::Array[Integer], index: T.nilable(Markers::Matcher::Index)).returns([ Float, Float ]) }
    def self.shared(one, other, index: nil)
      spans = Markers::Matcher.all(one, other, min: STRETCH, shifts: SHIFTS, index: index).map(&:a)
      upto = 0.0
      seconds = 0.0
      spans.each do |span|
        seconds += [ span.finish - [ span.start, upto ].max, 0.0 ].max
        upto = [ upto, span.finish ].max
      end
      shorter = [ one.size, other.size ].min * Markers::Matcher::SECONDS_PER_POINT
      [ shorter.zero? ? 0.0 : [ seconds / shorter, 1.0 ].min, seconds ]
    end

    private

    # The file of each of their videos in the library, by YouTube id.
    sig { returns(T::Hash[String, MediaFile]) }
    def here
      rows = Video.unscoped.where(household_id: @creator.household_id, youtube_id: shown.select(:youtube_id)).pluck(:id, :youtube_id).to_h
      Edition.where(playable_type: "Video", playable_id: rows.keys).includes(media_file: :media_streams).each_with_object({}) do |edition, found|
        file = edition.media_file
        found[rows.fetch(edition.playable_id)] ||= file if file && file.state_enum == MediaFile::State::Probed
      end
    end

    sig { returns(T.untyped) }
    def shown = @creator.videos.offered.where(role: Results::IN_IT, score: Evidence::UNSURE..).where.not(published_at: nil)

    # Two channels' videos from about the same time, not compared yet.
    sig { params(files: T::Hash[String, MediaFile]).returns(T::Array[[ CreatorVideo, CreatorVideo ]]) }
    def pairs(files)
      done = CreatorComparison.unscoped.where(creator_id: @creator.id).pluck(:one, :other).to_set
      shown.where(youtube_id: files.keys).order(published_at: :desc).to_a.combination(2).select do |one, other|
        one.creator_channel_id != other.creator_channel_id && Moments.same_stream?(one, other) && Moments.near_in_length?(one, other) &&
          !done.include?(CreatorComparison.pair(one.youtube_id, other.youtube_id))
      end
    end

    # nil when it can't be read, which its AnalysisRun says, or when this
    # run has read its share.
    sig { params(file: MediaFile).returns(T.nilable(T::Array[Integer])) }
    def print(file)
      return @prints[file.id] if @prints.key?(file.id)

      whole = AudioFingerprint::Segment::Whole
      kept = AudioFingerprint.find_by(media_file: file, segment: whole.serialize)
      return @prints[file.id] = kept.points if kept
      return nil if @read >= MOST_READ

      @read += 1
      @prints[file.id] = AnalysisRun.track(file, AnalysisRun::Step::SoundPrint, tool_version: "chromaprint") do
        Markers::Fingerprinter.for(file, whole, hold: @hold).points
      end
    rescue Markers::Fingerprinter::ReadFailed, Markers::Fingerprinter::NoAudio
      @prints[file.id] = nil
    end

    sig { params(one: CreatorVideo, other: CreatorVideo, a: T::Array[Integer], b: T::Array[Integer]).void }
    def write(one, other, a, b)
      index = @indexes[other.youtube_id] ||= Markers::Matcher.index(b)
      share, seconds = self.class.shared(a, b, index: index)
      first, second = CreatorComparison.pair(one.youtube_id, other.youtube_id)
      CreatorComparison.create_with(household_id: @creator.household_id, shared: share.round(3), same: share >= SAME && seconds >= LEAST)
        .create_or_find_by!(creator_id: @creator.id, one: first, other: second)
    end
  end
end
