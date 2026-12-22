# typed: strict
# frozen_string_literal: true

module Creators
  # Settles unsure guest spots by ear (PROPOSAL §5.6). What a creator sounds
  # like is learned from their own videos in the library; an unsure one is
  # listened to for it, from the library when it's there and otherwise from
  # a small copy of its sound, deleted straight after. Hearing them makes a
  # video sure. Not hearing them changes nothing: music, a phone line or a
  # quiet guest hide a voice.
  class Voice
    extend T::Sig

    # A piece at least this alike is them, and this share of the pieces
    # makes it them talking. Measured (PROPOSAL §5.6): none of one creator's
    # real clips had less, and none of 650 pairs of strangers had more. A
    # looser one mistook five.
    ALIKE = 0.55
    SHARE = 0.15
    PIECES_HEARD = 4
    PIECES = 40
    # Learning: from this many of their videos, pieces of each, and how much
    # of all that has to be the one voice.
    LEARN_FROM = T.let((3..6), T::Range[Integer])
    LEARN_PIECES = 40
    LEARN_SHARE = 0.3
    # Pieces of one voice, while finding whose there's most of.
    ONE_VOICE = 0.45
    LEARN_AGAIN = T.let(30.days, ActiveSupport::Duration)
    TRY_AGAIN = T.let(1.day, ActiveSupport::Duration)

    # A run's worth of copies from YouTube, and how long a video may be.
    MOST = 5
    LENGTHS = T.let((60..7200), T::Range[Integer])
    PAUSE = 20
    # Speech at the smallest size there is. Never the picture.
    FORMAT = "ba[abr<=70]/wa/ba"

    sig { params(creator: Creator, listening: Listening).void }
    def initialize(creator, listening: Listening.new)
      @creator = creator
      @listening = listening
      @voice = T.let(CreatorVoice.unscoped.create_with(household_id: creator.household_id).find_or_create_by!(creator_id: creator.id), CreatorVoice)
    end

    # How many were listened to.
    sig { returns(Integer) }
    def call
      return 0 unless Think::Models.configured?

      learn if due?
      return 0 unless @voice.known?

      count = listen
      Judge.new(@creator.reload).call if count.positive?
      count
    rescue Think::Voices::Error, Youtube::YtDlp::Error, ToolRunner::Error => e
      # What was heard before the trouble counts; the rest wait a day.
      @voice.update!(last_error: e.message.truncate(300), tried_at: Time.current)
      Judge.new(@creator.reload).call
      0
    rescue Pace::Wait
      # The rest are listened to after the next scan.
      Judge.new(@creator.reload).call
      0
    end

    # The middle of the voice there's most of among these, or nil when no
    # one voice is.
    sig { params(prints: T::Array[T::Array[Float]]).returns(T.nilable(T::Array[Float])) }
    def self.middle(prints)
      return nil if prints.empty?

      middle = T.must(prints.max_by { |print| prints.count { |other| likeness(print, other) > ONE_VOICE } })
      4.times { middle = mean(prints.select { |print| likeness(print, middle) > ONE_VOICE }.presence || [ middle ]) }
      prints.count { |print| likeness(print, middle) > ONE_VOICE } >= prints.size * LEARN_SHARE ? middle : nil
    end

    sig { params(one: T::Array[Float], other: T::Array[Float]).returns(Float) }
    def self.likeness(one, other)
      return 0.0 if one.size != other.size

      one.each_with_index.sum(0.0) { |number, at| number * other.fetch(at) }
    end

    sig { params(share: T.nilable(Float)).returns(T::Boolean) }
    def self.heard?(share) = share.to_f >= SHARE

    sig { params(prints: T::Array[T::Array[Float]]).returns(T::Array[Float]) }
    def self.mean(prints)
      sum = prints.transpose.map { |column| column.sum(0.0) }
      size = Math.sqrt(sum.sum { |number| number * number })
      size.zero? ? sum : sum.map { |number| number / size }
    end
    private_class_method :mean

    private

    sig { returns(T::Boolean) }
    def due?
      tried = @voice.tried_at
      return false if tried && tried > TRY_AGAIN.ago && !@voice.known?

      @voice.learned_at.nil? || T.must(@voice.learned_at) < LEARN_AGAIN.ago
    end

    # From several of their own videos, so a guest who talks through one
    # isn't taken for them.
    sig { void }
    def learn
      files = own_files
      @voice.update!(tried_at: Time.current)
      return if files.size < LEARN_FROM.min

      heard = files.map { |file| listen_to(file.path, file.duration_seconds.to_f, LEARN_PIECES) }
      model = heard.flatten.first&.model
      prints = heard.flatten.select { |print| print.model == model }.map(&:numbers)
      middle = self.class.middle(prints)
      in_how_many = middle ? heard.count { |some| some.any? { |print| self.class.likeness(print.numbers, middle) >= ALIKE } } : 0
      return if middle.nil? || in_how_many < LEARN_FROM.min

      # What another model heard can't be held against this one.
      @creator.videos.where.not(voice_checked_at: nil).update_all(voice_share: nil, voice_checked_at: nil) if @voice.model && @voice.model != model # rubocop:disable Rails/SkipsModelValidations
      @voice.update!(model: model, print: middle, videos: in_how_many, learned_at: Time.current, last_error: nil)
    end

    sig { returns(T::Array[MediaFile]) }
    def own_files
      own = @creator.videos.offered.where(role: Role::Official.serialize, short: false).order(published_at: :desc)
      files(own.pluck(:youtube_id)).values.select { |file| file.duration_seconds.to_f >= LENGTHS.min }.first(LEARN_FROM.max)
    end

    # Files in the library by YouTube id, in the order asked for.
    sig { params(ids: T::Array[String]).returns(T::Hash[String, MediaFile]) }
    def files(ids)
      videos = Video.unscoped.where(household_id: @creator.household_id, youtube_id: ids).pluck(:id, :youtube_id).to_h
      found = Edition.where(playable_type: "Video", playable_id: videos.keys).includes(:media_file).each_with_object({}) do |edition, all|
        file = edition.media_file
        all[videos.fetch(edition.playable_id)] ||= file if file && file.state_enum == MediaFile::State::Probed
      end
      ids.select { |id| found.key?(id) }.to_h { |id| [ id, found.fetch(id) ] }
    end

    sig { returns(Integer) }
    def listen
      waiting = unsure.to_a
      here = files(waiting.map(&:youtube_id))
      copied = 0
      waiting.count do |video|
        file = here[video.youtube_id]
        next hear(video, file.path, file.duration_seconds.to_f) if file
        next false if copied >= MOST || !LENGTHS.cover?(video.duration.to_f)

        sleep(PAUSE) if copied.positive?
        copied += 1
        copy(video) { |path| hear(video, path, video.duration.to_f) }
      end
    end

    # Ones the evidence says they may be in. Talk about them has their voice
    # in it too, played back.
    sig { returns(T.untyped) }
    def unsure
      @creator.videos.offered.unsure.where(role: [ Role::Guest, Role::Clips ].map(&:serialize), voice_checked_at: nil)
        .where.not(youtube_id: CreatorVerdict.unscoped.where(creator_id: @creator.id).select(:youtube_id)).order(published_at: :desc)
    end

    sig { params(video: CreatorVideo, path: String, duration: Float).returns(T::Boolean) }
    def hear(video, path, duration)
      prints = listen_to(path, duration, PIECES)
      heard = prints.count { |print| print.model == @voice.model && self.class.likeness(print.numbers, @voice.print) >= ALIKE }
      video.update!(voice_checked_at: Time.current, voice_share: heard < PIECES_HEARD ? 0.0 : (heard.to_f / prints.size).round(3))
      true
    end

    # One file with nothing to hear in it doesn't stop the others.
    sig { params(path: String, duration: Float, most: Integer).returns(T::Array[Think::Voices::Print]) }
    def listen_to(path, duration, most)
      @listening.call(path, duration, most: most)
    rescue Listening::Error => e
      Rails.logger.info("creators: #{File.basename(path)} #{e.message}")
      []
    end

    # Into the cache folder, for as long as it takes to listen. One YouTube
    # won't give isn't asked for again; the error ends the run.
    sig { params(video: CreatorVideo, block: T.proc.params(path: String).returns(T::Boolean)).returns(T::Boolean) }
    def copy(video, &block)
      FileUtils.mkdir_p(StreamPaths.cache)
      Dir.mktmpdir("voice", StreamPaths.cache.to_s) do |temp|
        written = Youtube::YtDlp.written_path(Youtube::YtDlp.download(Youtube::Urls.video_url(video.youtube_id), [
          "--no-simulate", "--print", "after_move:filepath", "--quiet", "--no-playlist", "-f", FORMAT,
          "--paths", "home:#{temp}", "--output", "sound.%(ext)s", "--retries", "1", "--socket-timeout", "30", "--no-part"
        ]), within: temp)
        raise Youtube::YtDlp::Error, "yt-dlp didn't write a file" if written.nil? || !File.file?(written)

        block.call(written)
      end
    rescue Youtube::YtDlp::Error
      video.update!(voice_checked_at: Time.current)
      raise
    end
  end
end
