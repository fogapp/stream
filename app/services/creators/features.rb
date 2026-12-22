# typed: strict
# frozen_string_literal: true

module Creators
  # A found video as what a small model can weigh (PROPOSAL §5.6): the
  # channel it's on, the evidence for it, how long it is, and the words of
  # its title. Each is a name and how much of it there is.
  module Features
    extend T::Sig

    # Evidence a model added itself is no evidence for the next one.
    OWN = T.let(%w[model learned verdict].freeze, T::Array[String])
    WORD = /[[:alpha:]][[:alnum:]']{2,}/
    MOST_WORDS = 14
    LENGTHS = T.let([ [ 60, "under a minute" ], [ 300, "under 5 minutes" ], [ 1200, "under 20 minutes" ], [ 3600, "under an hour" ], [ 10_800, "under 3 hours" ] ].freeze, T::Array[[ Integer, String ]])

    sig { params(video: CreatorVideo, role: Role, score: Float, reasons: T::Array[String]).returns(T::Hash[String, Float]) }
    def self.of(video, role: video.role_enum, score: video.score, reasons: video.reasons.map { |reason| reason["kind"] })
      found = { "channel:#{video.creator_channel_id}" => 1.5, "role:#{role.serialize}" => 0.7, "length:#{length(video)}" => 0.7, "score" => score.round(2) }
      (reasons - OWN).each { |kind| found["evidence:#{kind}"] = 0.7 }
      words = words(video.title)
      words.each { |word| found["word:#{word}"] = (1.5 / Math.sqrt(words.size)).round(3) }
      found
    end

    sig { params(title: String).returns(T::Array[String]) }
    def self.words(title)
      title.unicode_normalize(:nfkc).downcase.scan(WORD).reject { |word| Recommendations::Embedder::STOPWORDS.include?(word) }.uniq.first(MOST_WORDS)
    end

    # How alike two are, 0 to 1. A word half their videos share says little:
    # `common` is the share of videos each one is in.
    sig { params(one: T::Hash[String, Float], other: T::Hash[String, Float], common: T::Hash[String, Float]).returns(Float) }
    def self.alike(one, other, common)
      telling = ->(found) { found.reject { |name, _| name == "score" }.to_h { |name, much| [ name, much * -Math.log([ common.fetch(name, 0.0005), 0.0005 ].max) ] } }
      left = telling.call(one)
      right = telling.call(other)
      dot = left.sum { |name, much| much * right.fetch(name, 0.0) }
      size = Math.sqrt(left.values.sum { |much| much * much }) * Math.sqrt(right.values.sum { |much| much * much })
      size.zero? ? 0.0 : dot / size
    end

    sig { params(video: CreatorVideo).returns(String) }
    def self.length(video)
      seconds = video.duration
      return video.short ? "short" : "unknown" if seconds.nil?

      LENGTHS.find { |most, _| seconds < most }&.last || "3 hours or more"
    end
    private_class_method :length
  end
end
