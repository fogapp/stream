# typed: strict
# frozen_string_literal: true

module Markers
  # Markers for files (PROPOSAL §5.5). Chapters first — a file that names
  # its intro or credits is taken at its word. For a season of episodes,
  # the rest comes from audio: each episode against its neighbour, the
  # shared opening minutes being the intro and the shared closing ones the
  # credits; and a recap is the montage at the start of an episode made of
  # clips from the ones before it.
  module Detector
    extend T::Sig

    INTRO_MAX = 150.0
    CREDITS_MAX = 420.0
    # A recap: clips of at least 3 s from earlier episodes, no more than
    # 10 s apart, adding up to at least 12 s, starting in the first 90 s.
    RECAP_CLIP_MIN = 3.0
    RECAP_GAP = 10.0
    RECAP_MIN = 12.0
    RECAP_STARTS_WITHIN = 90.0
    RECAP_LOOKBACK = 3

    CHAPTER_KINDS = T.let({
      /\A(intro|opening|op|opening credits|title sequence)\b/i => Marker::Kind::Intro,
      /\A(recap|previously)\b/i => Marker::Kind::Recap,
      /\A(credits|end credits|ending|ed|closing credits)\b/i => Marker::Kind::Credits
    }.freeze, T::Hash[Regexp, Marker::Kind])

    sig { params(file: MediaFile).returns(T::Array[Marker]) }
    def self.from_chapters(file)
      Array(file.chapters).filter_map do |chapter|
        kind = CHAPTER_KINDS.find { |pattern, _| chapter["title"].to_s.strip.match?(pattern) }&.last
        next nil if kind.nil?

        Marker.offer(file, kind, start: chapter["start"].to_f, finish: chapter["end"].to_f, source: Marker::Source::Chapter)
      end
    end

    # A file's fingerprints, read once for as long as a season is worked on.
    Prints = T.type_alias { T::Hash[[ String, AudioFingerprint::Segment ], AudioFingerprint] }

    # A file's own trouble — Fingerprinter::ReadFailed or NoAudio — rather
    # than the share's (a ToolRunner::Timeout, which the job tries again
    # later) or the tool's (no chromaprint, which it stands down for) is
    # recorded on that file's AnalysisRun, and the rest of the season goes
    # on without it.

    # The fingerprints of one season's comparison: each read once, a file
    # whose whole print is wanted anyway read whole once with its opening
    # and closing minutes cut from it, a whole print's index made once for
    # every opening compared with it, and a file that couldn't be read
    # remembered so it isn't read again.
    class Reads
      extend T::Sig

      sig { params(prints: Prints, hold: T.nilable(ToolRunner::Hold), whole_first: T::Set[String]).void }
      def initialize(prints, hold:, whole_first:)
        @prints = prints
        @hold = hold
        @whole_first = whole_first
        @indexes = T.let({}, T::Hash[String, Matcher::Index])
        @failed = T.let({}, T::Hash[[ String, AudioFingerprint::Segment ], StandardError])
      end

      sig { params(file: MediaFile, segment: AudioFingerprint::Segment).returns(AudioFingerprint) }
      def fingerprint(file, segment)
        key = [ file.id, segment ]
        cached = @prints[key]
        return cached if cached

        failed = @failed[key]
        raise failed if failed

        begin
          @prints[key] = read(file, segment)
        rescue Fingerprinter::ReadFailed, Fingerprinter::NoAudio => e
          @failed[key] = e
          raise
        end
      end

      sig { params(file: MediaFile).returns(Matcher::Index) }
      def index(file) = @indexes[file.id] ||= Matcher.index(fingerprint(file, AudioFingerprint::Segment::Whole).points)

      sig { params(file: MediaFile, segment: AudioFingerprint::Segment).returns(T::Boolean) }
      def unreadable?(file, segment) = @failed.key?([ file.id, segment ])

      sig { params(file: MediaFile, segment: AudioFingerprint::Segment).returns(T.nilable(StandardError)) }
      def failure(file, segment) = @failed[[ file.id, segment ]]

      # A whole episode's print is the big one: let go of it once no later
      # episode looks back this far.
      sig { params(file: MediaFile).void }
      def forget_whole(file)
        @prints.delete([ file.id, AudioFingerprint::Segment::Whole ])
        @indexes.delete(file.id)
      end

      private

      sig { params(file: MediaFile, segment: AudioFingerprint::Segment).returns(AudioFingerprint) }
      def read(file, segment)
        whole = AudioFingerprint::Segment::Whole
        return Fingerprinter.for(file, segment, hold: @hold) if segment == whole || !@whole_first.include?(file.id)

        begin
          Fingerprinter.from_whole(file, segment, fingerprint(file, whole))
        rescue Fingerprinter::ReadFailed
          # A whole read can fail where the minutes asked for are fine (a
          # bad sector near the end): read just those.
          Fingerprinter.for(file, segment, hold: @hold)
        end
      end
    end

    # A season's episodes are filed one by one, each asking for the season:
    # the comparison waits for its neighbours, and those that arrive before
    # it starts share it. One that arrives later asks again.
    QUEUE_WAIT = T.let(5.minutes, ActiveSupport::Duration)

    sig { params(show: Show, season_number: Integer, priority: Integer).void }
    def self.detect_later(show, season_number, priority:)
      return unless Rails.cache.write("stream/markers/queued/#{show.id}/#{season_number}", true, unless_exist: true, expires_in: QUEUE_WAIT)

      DetectMarkersJob.set(wait: QUEUE_WAIT, priority: priority).perform_later(show.id, season_number)
    end

    # Every episode of one season with a readable file. A season's episodes
    # each ask for this as they are filed, so a season already compared with
    # exactly these files is left alone. One file that can't be read is
    # recorded on its AnalysisRun and passed over: the rest of the season is
    # compared without it, and the season is asked again next time.
    sig { params(show: Show, season_number: Integer, hold: T.nilable(ToolRunner::Hold)).returns(Integer) }
    def self.detect_season(show, season_number, hold: nil)
      files = season_files(show, season_number)
      files.each { |file| from_chapters(file) }
      return 0 if files.size < 2

      before = season_number > 1 ? season_files(show, season_number - 1, last: RECAP_LOOKBACK) : []
      compared = signature(files + before)
      return 0 if Rails.cache.read(settled_key(show.id, season_number)) == compared

      found = 0
      complete = T.let(true, T::Boolean)
      # Every episode but the last is looked back at whole by a later one,
      # and the season before's last few by the first.
      reads = Reads.new(cached_ends(files + before), hold: hold, whole_first: (files[0...-1].to_a + before).to_set(&:id))
      files.each_with_index do |file, index|
        complete &= on_its_own(file) { found += compare_ends(file, neighbours(files, index), reads) }
      end
      # With intros and credits known (so they aren't taken for recap
      # clips), each episode against the ones before it.
      themes = Marker.where(media_file_id: (files + before).map(&:id), kind: [ Marker::Kind::Intro, Marker::Kind::Credits ].map(&:serialize))
        .group_by(&:media_file_id)
      files.each_with_index do |file, index|
        earlier = files.first(index).last(RECAP_LOOKBACK)
        earlier = before if earlier.empty?
        complete &= on_its_own(file) { found += 1 if recap_against(file, earlier, themes, reads) } if earlier.any?
        reads.forget_whole(T.must(files[index - RECAP_LOOKBACK])) if index >= RECAP_LOOKBACK
      end
      Rails.cache.write(settled_key(show.id, season_number), compared) if complete
      found
    end

    # One file's markers as its AnalysisRun, a file it couldn't be read for
    # left failed there rather than ending the season. Whether it was done.
    sig { params(file: MediaFile, blk: T.proc.void).returns(T::Boolean) }
    def self.on_its_own(file, &blk)
      AnalysisRun.track(file, AnalysisRun::Step::Markers, tool_version: "chromaprint", &blk)
      true
    rescue Fingerprinter::ReadFailed, Fingerprinter::NoAudio
      false
    end
    private_class_method :on_its_own

    # The episodes to compare one with, nearest first: the next, the one
    # before, then a step further each way.
    sig { params(files: T::Array[MediaFile], index: Integer).returns(T::Array[MediaFile]) }
    def self.neighbours(files, index)
      [ index + 1, index - 1, index + 2, index - 2 ].select { |at| at.between?(0, files.size - 1) }.map { |at| T.must(files[at]) }
        .reject { |other| other == files[index] }.uniq
    end

    # A file's intro and credits against the nearest neighbour that can be
    # read. Its own read failing is its failure; a neighbour's, the next
    # neighbour's turn — and only when none can be is it this file's.
    sig { params(file: MediaFile, candidates: T::Array[MediaFile], reads: Reads).returns(Integer) }
    def self.compare_ends(file, candidates, reads)
      ends = [ AudioFingerprint::Segment::Head, AudioFingerprint::Segment::Tail ]
      failure = T.let(nil, T.nilable(StandardError))
      candidates.each do |other|
        begin
          ends.each { |segment| reads.fingerprint(other, segment) }
        rescue Fingerprinter::ReadFailed, Fingerprinter::NoAudio => e
          failure ||= e
          next
        end
        found = 0
        found += 1 if detect(file, other, AudioFingerprint::Segment::Head, Marker::Kind::Intro, INTRO_MAX, reads)
        found += 1 if detect(file, other, AudioFingerprint::Segment::Tail, Marker::Kind::Credits, CREDITS_MAX, reads)
        return found
      end
      raise failure if failure

      0
    end
    private_class_method :compare_ends

    # A recap against the earlier episodes that can be read whole.
    sig do
      params(file: MediaFile, earlier: T::Array[MediaFile], themes: T::Hash[String, T::Array[Marker]], reads: Reads)
        .returns(T.nilable(Marker))
    end
    def self.recap_against(file, earlier, themes, reads)
      whole = AudioFingerprint::Segment::Whole
      loop do
        readable = earlier.reject { |other| reads.unreadable?(other, whole) }
        # Nothing before it could be read: that's this episode's failure.
        raise T.must(reads.failure(T.must(earlier.first), whole)) if readable.empty?

        begin
          return detect_recap(file, readable, themes, reads)
        rescue Fingerprinter::ReadFailed, Fingerprinter::NoAudio
          # Its own opening is its own failure; an earlier episode's whole
          # print is passed over, and the rest compared.
          raise if reads.unreadable?(file, AudioFingerprint::Segment::Head)
        end
      end
    end
    private_class_method :recap_against

    # Asked for by a person: compare the season again whatever was done before.
    sig { params(show_id: String, season_number: Integer).void }
    def self.forget_season(show_id, season_number)
      Rails.cache.delete(settled_key(show_id, season_number))
    end

    sig { params(show_id: String, season_number: Integer).returns(String) }
    def self.settled_key(show_id, season_number) = "stream/markers/season/#{show_id}/#{season_number}"

    # The files a comparison was made of: a new, replaced or changed one
    # makes it a different season.
    sig { params(files: T::Array[MediaFile]).returns(String) }
    def self.signature(files)
      Digest::SHA256.hexdigest(files.map { |file| [ file.id, file.size, file.mtime.to_i ].join(":") }.sort.join("|"))
    end

    # The openings and endings already read of these files, in one query
    # rather than one per file and end. A whole episode's is left to be read
    # when it's wanted: it's the big one.
    sig { params(files: T::Array[MediaFile]).returns(Prints) }
    def self.cached_ends(files)
      AudioFingerprint.where(media_file_id: files.map(&:id), segment: [ AudioFingerprint::Segment::Head, AudioFingerprint::Segment::Tail ].map(&:serialize))
        .to_h { |print| [ [ print.media_file_id, print.segment_enum ], print ] }
    end

    # The largest readable file of each episode of a season (or of its last
    # few), in episode order.
    sig { params(show: Show, season_number: Integer, last: T.nilable(Integer)).returns(T::Array[MediaFile]) }
    def self.season_files(show, season_number, last: nil)
      episode_ids = show.episodes.where(season_number: season_number).order(:episode_number).pluck(:id)
      episode_ids = episode_ids.last(last) if last
      editions = Edition.where(playable_type: "Episode", playable_id: episode_ids).pluck(:playable_id, :media_file_id)
      readable = MediaFile.playable.where(id: editions.map(&:last).uniq).includes(:media_streams).index_by(&:id)
      of_episode = editions.group_by(&:first).transform_values { |pairs| pairs.filter_map { |_, file_id| readable[file_id] } }
      episode_ids.filter_map { |id| of_episode[id]&.max_by(&:size) }.uniq
    end

    sig do
      params(file: MediaFile, earlier: T::Array[MediaFile], themes: T::Hash[String, T::Array[Marker]], reads: Reads)
        .returns(T.nilable(Marker))
    end
    def self.detect_recap(file, earlier, themes, reads)
      head = reads.fingerprint(file, AudioFingerprint::Segment::Head)
      intro = themes.fetch(file.id, []).find { |marker| marker.kind_enum == Marker::Kind::Intro }
      clips = earlier.flat_map do |other|
        whole = reads.fingerprint(other, AudioFingerprint::Segment::Whole)
        skip = themes.fetch(other.id, [])
        Matcher.all(head.points, whole.points, min: RECAP_CLIP_MIN, max: 120.0, shifts: 40, index: reads.index(other))
          .reject { |match| skip.any? { |marker| overlaps?(match.b, marker) } }
          .filter_map { |match| before_intro(match.a, intro) }
      end
      region = merge(clips).find { |span, matched| span.start <= RECAP_STARTS_WITHIN && matched >= RECAP_MIN }
      return nil if region.nil?

      span, matched = region
      # A recap that starts in the first few seconds starts the episode.
      start = span.start < 5 ? 0.0 : span.start
      Marker.offer(file, Marker::Kind::Recap, start: start, finish: span.finish, source: Marker::Source::Detected,
        confidence: (matched / (span.finish - start)).clamp(0.0, 1.0).round(3))
    end

    # Clips close together as regions, each with how much of it matched.
    sig { params(clips: T::Array[Matcher::Span]).returns(T::Array[[ Matcher::Span, Float ]]) }
    def self.merge(clips)
      regions = T.let([], T::Array[[ Matcher::Span, Float ]])
      clips.sort_by(&:start).each do |clip|
        last = regions.last
        if last && clip.start - last[0].finish <= RECAP_GAP
          merged = Matcher::Span.new(start: last[0].start, finish: [ last[0].finish, clip.finish ].max)
          regions[-1] = [ merged, last[1] + [ clip.finish - [ clip.start, last[0].finish ].max, 0.0 ].max ]
        else
          regions << [ clip, clip.duration ]
        end
      end
      regions
    end

    # A recap runs up to the intro: a clip reaching into it (the two are
    # often back to back, and the intro's found edge can be a second or two
    # early) is cut at it; one inside it isn't a recap clip.
    sig { params(span: Matcher::Span, intro: T.nilable(Marker)).returns(T.nilable(Matcher::Span)) }
    def self.before_intro(span, intro)
      return span if intro.nil? || span.finish <= intro.start_seconds
      return nil if span.start >= intro.start_seconds

      cut = Matcher::Span.new(start: span.start, finish: intro.start_seconds)
      cut.duration >= RECAP_CLIP_MIN ? cut : nil
    end

    sig { params(span: Matcher::Span, marker: Marker).returns(T::Boolean) }
    def self.overlaps?(span, marker) = span.start < marker.end_seconds && span.finish > marker.start_seconds

    sig do
      params(file: MediaFile, other: MediaFile, segment: AudioFingerprint::Segment, kind: Marker::Kind, max: Float, reads: Reads)
        .returns(T.nilable(Marker))
    end
    def self.detect(file, other, segment, kind, max, reads)
      mine = reads.fingerprint(file, segment)
      theirs = reads.fingerprint(other, segment)
      # The theme is the first shared stretch of the opening minutes; the
      # credits music the last of the closing ones.
      matches = Matcher.all(mine.points, theirs.points, max: max)
      match = kind == Marker::Kind::Credits ? matches.last : matches.first
      return nil if match.nil?

      start = mine.offset_seconds + match.a.start
      finish = mine.offset_seconds + match.a.finish
      # Credits run to the end; the matched music may stop a little before.
      finish = file.duration_seconds.to_f if kind == Marker::Kind::Credits && file.duration_seconds.to_f - finish < 20
      Marker.offer(file, kind, start: start, finish: finish, source: Marker::Source::Detected, confidence: match.confidence)
    end
  end
end
