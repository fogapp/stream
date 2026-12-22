# typed: strict
# frozen_string_literal: true

module Creators
  # Who is being looked for (PROPOSAL §5.6), as the evidence reads them:
  # their names, the channels that are theirs, and the places that link to
  # them. Everything here was confirmed by a person picking the identity.
  class Subject < T::Struct
    extend T::Sig

    # A name of theirs, and how many people and things of note have it
    # (Wikidata's entries by exactly that name). Theirs alone, seeing it is
    # seeing them: "Northernlion" is one person. Shared, it only suggests:
    # a few namesakes ("Ludwig") are worth asking about, a crowd of them
    # ("Dream") isn't without something else to go on.
    class Name < T::Struct
      extend T::Sig

      FEW = 5

      const :text, String
      const :namesakes, Integer

      sig { returns(T::Boolean) }
      def distinct? = namesakes <= 1

      # A first and last name is worth asking about however many share it:
      # seldom are two of them on YouTube.
      sig { returns(T::Boolean) }
      def crowded? = namesakes > FEW && !text.strip.include?(" ")
    end

    const :names, T::Array[Name]
    const :channel_ids, T::Set[String]
    # YouTube handles, without the @.
    const :handles, T::Array[String], default: []
    # Accounts elsewhere that a clip's description credits, as host/path:
    # "twitch.tv/northernlion".
    const :accounts, T::Array[String], default: []
    # What they're called elsewhere, for an @mention: their handle on X.
    const :mentions, T::Array[String], default: []
    # Words their own uploads keep using, which tell a shared name's owners
    # apart: "minecraft" beside "Dream".
    const :topics, T::Set[String], default: Set.new

    # Nothing under this is a name on its own ("NL", "MB").
    SHORTEST_NAME = 4

    # How many of their own uploads a word is in before it's a topic.
    TOPIC_SHARE = 0.2

    sig { params(titles: T::Array[String], names: T::Array[String]).returns(T::Set[String]) }
    def self.topics_from(titles, names: [])
      own = names.flat_map { |name| words(name) }.to_set
      titles.flat_map { |title| words(title).uniq }.tally
        .select { |word, count| count >= 2 && count >= titles.size * TOPIC_SHARE && !own.include?(word) }.keys.to_set
    end

    # The names worth looking for. Someone known by a name nobody else has
    # isn't looked for by a word they share: "Northern" finds the weather,
    # and whoever means Northernlion says so.
    sig { params(main: String, names: T::Array[Name]).returns(T::Array[Name]) }
    def self.telling(main, names)
      return names unless names.any? { |name| name.text.casecmp?(main) && name.distinct? }

      names.select { |name| name.distinct? || name.text.strip.include?(" ") }
    end

    # What to search YouTube for: names enough to find them by, a crowded
    # one beside something they're known for.
    sig { params(most: Integer).returns(T::Array[String]) }
    def queries(most: 4)
      usable = names.reject { |name| name.text.length < SHORTEST_NAME }.uniq { |name| name.text.downcase.delete(" ") }
      usable.sort_by.with_index { |name, index| [ name.crowded? ? 1 : 0, index ] }.first(most)
        .map { |name| name.crowded? && topics.any? ? "#{name.text} #{topics.first}" : name.text }
    end

    sig { params(text: String).returns(T::Array[String]) }
    def self.words(text)
      T.cast(text.downcase.scan(/[[:alpha:]]{4,}/), T::Array[String]).reject { |word| Recommendations::Embedder::STOPWORDS.include?(word) }
    end

    sig { params(text: String).returns(T::Boolean) }
    def named_surely?(text) = distinct_pattern.match?(text)

    sig { params(text: String).returns(T::Boolean) }
    def named_maybe?(text) = shared_pattern.match?(text)

    # By a name only a few others have.
    sig { params(text: String).returns(T::Boolean) }
    def named_likely?(text) = likely_pattern.match?(text)

    # The title is somebody else's words about them: the first time it names
    # them is as what's being talked about. "X talks about Jerma", where
    # "Jerma talks about X" is Jerma talking.
    TALKED_ABOUT = /\b(?:about|on|of|(?:react(?:s|ing)?|respon(?:d|ds|ding|se|ses))\s+to|defend(?:s|ed|ing)?|expos(?:es|ed|ing)|vs)\s+(?:the\s+)?@?\z/i

    sig { params(text: String).returns(T::Boolean) }
    def talked_about?(text)
      first = [ distinct_pattern.match(text), shared_pattern.match(text) ].compact.min_by { |match| match.begin(0) }
      first ? TALKED_ABOUT.match?(first.pre_match) : false
    end

    # A link to one of their channels or accounts, or an @mention.
    sig { params(text: String).returns(T::Boolean) }
    def linked?(text) = link_pattern.match?(text) || channel_ids.any? { |id| text.include?(id) }

    sig { params(text: String).returns(T::Boolean) }
    def topical?(text) = self.class.words(text).any? { |word| topics.include?(word) }

    private

    sig { returns(Regexp) }
    def distinct_pattern = @distinct_pattern ||= T.let(pattern(names.select(&:distinct?)), T.nilable(Regexp))

    sig { returns(Regexp) }
    def shared_pattern = @shared_pattern ||= T.let(pattern(names.reject(&:distinct?)), T.nilable(Regexp))

    sig { returns(Regexp) }
    def likely_pattern = @likely_pattern ||= T.let(pattern(names.reject(&:distinct?).reject(&:crowded?)), T.nilable(Regexp))

    # A name as a whole word or words, however it's spaced: "Northern Lion"
    # and "DanGheesling" are both how people write them.
    sig { params(from: T::Array[Name]).returns(Regexp) }
    def pattern(from)
      forms = from.map(&:text).reject { |text| text.length < SHORTEST_NAME }.map { |text| text.split.map { |part| Regexp.escape(part) }.join("\\s?") }
      forms.empty? ? /(?!)/ : /(?<![[:alnum:]])(?:#{forms.join("|")})(?![[:alnum:]])/i
    end

    sig { returns(Regexp) }
    def link_pattern
      @link_pattern ||= T.let(begin
        youtube = handles.map { |handle| Regexp.escape(handle) }
        places = accounts.map { |account| "#{Regexp.escape(account)}(?![\\w.-]*\\w)" }
        places += youtube.map { |handle| "youtube\\.com/(?:@|c/|user/)?#{handle}(?![\\w-])" }
        places += (youtube + mentions.map { |mention| Regexp.escape(mention) }).uniq.map { |handle| "(?<![\\w/.])@#{handle}(?![\\w-])" }
        places.empty? ? /(?!)/ : /#{places.join("|")}/i
      end, T.nilable(Regexp))
    end
  end
end
