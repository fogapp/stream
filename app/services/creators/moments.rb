# typed: strict
# frozen_string_literal: true

module Creators
  # The same moment, cut by more than one channel (PROPOSAL §5.6). Before
  # anything is downloaded there's only what they say: the day of the
  # stream, and their titles. That's a guess, good enough to not fetch a
  # second one by itself. Once two are here their sound settles it
  # (Creators::Sound), and only then does the library show one for both.
  class Moments
    extend T::Sig

    TITLE = "title"
    SOUND = "sound"

    # Days between two channels' posts when neither says which stream.
    NEAR = 4
    # The share of both titles' words, by weight, that has to agree, and
    # how many of them.
    TITLES_AGREE = 0.42
    WORDS = 2
    # A best-of holds many moments: it isn't the same as any one of them.
    MOST_LONGER = 3.0
    # And together they have to say more than one word nobody else uses
    # would: "One" and "Krillion" are in too many titles to.
    TELLING = 1.1
    # The game or the series, at the end of every title of it.
    LABEL = /\s*(?:\([^)]*\)|\[[^\]]*\]|\s\|\s.*)\s*\z/
    BRACKETED = /\([^)]+\)\s*\z/
    # A series names its month, or its part, on every one; and words that
    # say nothing of what happens.
    PLAIN = T.let((Date::MONTHNAMES.compact.map(&:downcase) + %w[the and are was were you your his her its this that these those they them for with from who what when how why not all
      has have had can could will would just get gets got more most one out about into over than then there here their our too very really finally best highlights compilation part episode week shorts plays reacts react tries tried playing new full stream clips clip funny moments]).to_set.freeze, T::Set[String])

    # What a person said about one that goes for every cut of it.
    SAYS_IT_ALL = T.let([ CreatorVerdict::Reason::NotMyThing, CreatorVerdict::Reason::Duplicate ].map(&:serialize).freeze, T::Array[String])

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
    end

    # Groups them again from what's known now.
    sig { void }
    def call
      videos = @creator.videos.offered.where(role: Results::IN_IT, score: Evidence::UNSURE..).where.not(published_at: nil).to_a
      date(videos)
      heard = CreatorComparison.unscoped.where(creator_id: @creator.id).pluck(:one, :other, :same)
      apart = heard.reject(&:last).to_set { |one, other, _| [ one, other ] }
      surely = heard.select(&:last).map { |one, other, _| [ one, other ] }
      save(videos, group(videos, surely, alike(videos).reject { |pair| apart.include?(pair) }), surely.flatten.to_set)
    end

    # Of each moment among these, all but the one to keep.
    sig { params(videos: T::Array[CreatorVideo]).returns(T::Array[CreatorVideo]) }
    def self.spares(videos)
      videos.select(&:moment).group_by { |video| [ video.creator_id, video.moment ] }.values.flat_map { |same| same.sort_by { |video| rank(video) }.drop(1) }
    end

    # Which one to keep: a preferred editor's, then their own channel's,
    # then what's most to this household's taste, then the fuller cut.
    sig { params(video: CreatorVideo).returns(T::Array[T.untyped]) }
    def self.rank(video)
      channel = T.must(video.creator_channel)
      [ channel.preferred ? 0 : 1, video.role_enum == Role::Official ? 0 : 1, -(video.taste_score || 0.5).round(1), -video.duration.to_f, video.youtube_id ]
    end

    # Out of what could come by itself: a second cut of something that's
    # here or on its way, or that somebody has had enough of; and all but
    # one of a moment that isn't.
    sig { params(candidates: T.untyped).returns(T::Array[String]) }
    def unneeded(candidates)
      waiting = candidates.where.not(moment: nil).includes(:creator_channel).to_a
      return [] if waiting.empty?

      done = settled(waiting.map(&:moment).uniq)
      covered, open = waiting.partition { |video| done.include?(video.moment) }
      (covered + self.class.spares(open)).map(&:id)
    end

    private

    sig { params(moments: T::Array[T.nilable(String)]).returns(T::Set[String]) }
    def settled(moments)
      cuts = @creator.videos.where(moment: moments)
      ids = cuts.select(:youtube_id)
      here = Video.unscoped.where(household_id: @creator.household_id, youtube_id: ids, id: Edition.readable.where(playable_type: "Video").select(:playable_id)).pluck(:youtube_id)
      here += YoutubeDownload.unscoped.where(household_id: @creator.household_id, youtube_id: ids, state: [ *Budget::COMING, YoutubeDownload::State::Done.serialize ]).pluck(:youtube_id)
      here += CreatorVerdict.unscoped.where(creator_id: @creator.id, youtube_id: ids, reason: SAYS_IT_ALL).pluck(:youtube_id)
      (cuts.where(youtube_id: here).pluck(:moment) + cuts.where.not(picked_at: nil).pluck(:moment)).to_set
    end

    sig { params(videos: T::Array[CreatorVideo]).void }
    def date(videos)
      videos.each { |video| video.stream_on = StreamDate.of(video.title, video.description, video.published_at&.to_date) }
    end

    # Pairs whose titles say they're the same bit of the same stream, the
    # most alike first.
    sig { params(videos: T::Array[CreatorVideo]).returns(T::Array[[ String, String ]]) }
    def alike(videos)
      labels = labels(videos)
      words = videos.to_h { |video| [ video.id, telling(video.title) - labels ] }
      seen = words.values.flat_map(&:to_a).tally
      enough = TELLING * Math.log([ videos.size, 2 ].max)
      weight = seen.transform_values { |count| Math.log(videos.size.to_f / count) }
      total = words.transform_values { |set| set.sum { |word| weight.fetch(word) } }
      by_word = T.let({}, T::Hash[String, T::Array[CreatorVideo]])
      pairs = T.let({}, T::Hash[[ String, String ], Float])
      videos.each do |video|
        own = words.fetch(video.id)
        # Only those it shares two words with are worth a look.
        own.flat_map { |word| by_word.fetch(word, []) }.tally.each do |other, shared|
          next if shared < WORDS || !could_be_same?(video, other)

          common = (own & words.fetch(other.id)).sum { |word| weight.fetch(word) }
          agree = 2 * common / (total.fetch(video.id) + total.fetch(other.id))
          pairs[CreatorComparison.pair(video.youtube_id, other.youtube_id)] = agree if common >= enough && agree >= TITLES_AGREE
        end
        own.each { |word| (by_word[word] ||= []) << video }
      end
      pairs.sort_by { |pair, agree| [ -agree, pair ] }.map(&:first)
    end

    sig { params(one: CreatorVideo, other: CreatorVideo).returns(T::Boolean) }
    def could_be_same?(one, other)
      return false if one.creator_channel_id == other.creator_channel_id || one.short != other.short
      return false if !one.short && (one.duration.nil? || other.duration.nil?)

      self.class.same_stream?(one, other) && self.class.near_in_length?(one, other)
    end

    # Both say which, and it's the same one (midnight falls inside a
    # stream); or they were posted within days of each other.
    sig { params(one: CreatorVideo, other: CreatorVideo).returns(T::Boolean) }
    def self.same_stream?(one, other)
      return (T.must(one.stream_on) - T.must(other.stream_on)).abs <= 1 if one.stream_on && other.stream_on

      (one.published_at.to_f - other.published_at.to_f).abs <= NEAR.days.to_i
    end

    sig { params(one: CreatorVideo, other: CreatorVideo).returns(T::Boolean) }
    def self.near_in_length?(one, other)
      lengths = [ one.duration, other.duration ].compact.sort
      lengths.size < 2 || T.must(lengths.last) <= MOST_LONGER * T.must(lengths.first)
    end

    # A game's name in brackets on two titles is what's being played in any
    # title that has it, not what happens there.
    sig { params(videos: T::Array[CreatorVideo]).returns(T::Set[String]) }
    def labels(videos)
      videos.filter_map { |video| video.title[BRACKETED] }.flat_map { |label| bare(label).to_a }.tally.select { |_, count| count > 1 }.keys.to_set
    end

    # A title's words without their name, or an s on the end.
    sig { params(title: String).returns(T::Set[String]) }
    def telling(title)
      said = title
      said = said.sub(LABEL, "") while said.match?(LABEL)
      bare(said)
    end

    sig { params(text: String).returns(T::Set[String]) }
    def bare(text)
      @names ||= T.let(@creator.as_subject.names.flat_map { |name| Features.words(name.text) }.to_set, T.nilable(T::Set[String]))
      names = @names
      Features.words(text.tr("’", "'")).map { |word| word.delete_suffix("'s").delete("'") }
        .reject { |word| names.include?(word) || PLAIN.include?(word) || word.match?(/\A\d+\z/) }
        .to_set { |word| word.length > 4 ? word.delete_suffix("s") : word }
    end

    # Each video's group, named after the first of it. What was heard holds
    # whatever it joins. What was only read stops where it would put two of
    # one channel's together: nobody cuts the same moment twice, so that's a
    # series, not a moment.
    sig do
      params(videos: T::Array[CreatorVideo], surely: T::Array[[ String, String ]], guessed: T::Array[[ String, String ]]).returns(T::Hash[String, String])
    end
    def group(videos, surely, guessed)
      channel = videos.to_h { |video| [ video.youtube_id, video.creator_channel_id ] }
      groups = T.let(channel.keys.to_h { |id| [ id, [ id ] ] }, T::Hash[String, T::Array[String]])
      join = lambda do |one, other|
        together = groups.fetch(one) | groups.fetch(other)
        together.each { |id| groups[id] = together }
      end
      surely.each { |one, other| join.call(one, other) if channel.key?(one) && channel.key?(other) }
      guessed.each do |one, other|
        next if groups.fetch(one).equal?(groups.fetch(other))

        join.call(one, other) if (groups.fetch(one) + groups.fetch(other)).map { |id| channel.fetch(id) }.then { |all| all.uniq.size == all.size }
      end
      groups.reject { |_, together| together.one? }.transform_values { |together| together.min.to_s }
    end

    sig { params(videos: T::Array[CreatorVideo], moments: T::Hash[String, String], surely: T::Set[String]).void }
    def save(videos, moments, surely)
      videos.each do |video|
        moment = moments[video.youtube_id]
        video.assign_attributes(moment: moment, moment_by: moment && (surely.include?(video.youtube_id) ? SOUND : TITLE))
      end
      now = Time.current
      rows = videos.select(&:changed?).map { |video| video.attributes.symbolize_keys.merge(updated_at: now) }
      rows.each_slice(Judge::BATCH) { |some| CreatorVideo.upsert_all(some, unique_by: %i[creator_id youtube_id], update_only: %i[stream_on moment moment_by]) } # rubocop:disable Rails/SkipsModelValidations
      @creator.videos.where.not(moment: nil).where.not(id: videos.map(&:id)).update_all(moment: nil, moment_by: nil) # rubocop:disable Rails/SkipsModelValidations
    end
  end
end
