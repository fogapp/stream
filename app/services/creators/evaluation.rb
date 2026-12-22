# typed: strict
# frozen_string_literal: true

module Creators
  # How well the evidence does on real videos somebody labelled by hand
  # (spec/fixtures/creators): what `bin/rails creators:evaluate` prints and
  # the spec holds it to. Precision is what matters: of the videos it's
  # sure of, how many really have the creator in them.
  module Evaluation
    extend T::Sig

    class Miss < T::Struct
      const :title, String
      const :channel, String
      const :label, String
      const :role, String
      const :score, Float
    end

    class Report < T::Struct
      extend T::Sig

      const :name, String
      # Labelled videos not on the creator's own channels: those are never in doubt.
      const :judged, Integer
      const :sure, Integer
      const :sure_right, Integer
      const :features, Integer
      # Of the videos they're in, those either sure or put to a person.
      const :offered, Integer
      const :wrong, T::Array[Miss]
      const :missed, T::Array[Miss]

      sig { returns(Float) }
      def precision = sure.zero? ? 1.0 : sure_right.to_f / sure

      sig { returns(Float) }
      def reach = features.zero? ? 1.0 : offered.to_f / features
    end

    sig { params(data: T::Hash[String, T.untyped]).returns(Subject) }
    def self.subject(data)
      creator = data.fetch("creator")
      own = data.fetch("channels").slice(*creator.fetch("youtube")).values.flat_map { |channel| channel.fetch("feed").map { |upload| upload.fetch("title") } }
      names = [ creator.fetch("name"), *creator.fetch("aliases") ].uniq
      Subject.new(
        names: names.map { |name| Subject::Name.new(text: name, namesakes: creator.fetch("namesakes").fetch(name)) },
        channel_ids: creator.fetch("youtube").to_set, handles: creator.fetch("youtube_handles"),
        accounts: creator.fetch("twitch").map { |login| "twitch.tv/#{login}" }, mentions: creator.fetch("x"),
        topics: Subject.topics_from(own, names: names)
      )
    end

    sig { params(data: T::Hash[String, T.untyped]).returns(Report) }
    def self.run(data)
      subject = subject(data)
      profiles = data.fetch("channels").transform_values do |channel|
        Evidence.profile(subject, channel.fetch("feed").map { |upload| [ upload.fetch("title"), upload.fetch("description").to_s ] },
          about: channel["about"].to_s)
      end
      labelled = data.fetch("videos").reject { |video| video["label"] == "unclear" || subject.channel_ids.include?(video["channel_id"]) }
      judged = labelled.map do |video|
        item = Evidence::Item.new(title: video.fetch("title"), channel_id: video.fetch("channel_id"), channel_title: video.fetch("channel_title"),
          duration: video["duration"]&.to_f)
        [ video, Evidence.judge(subject, item, profiles[video.fetch("channel_id")]) ]
      end
      sure = judged.select { |_, judgement| judgement.sure? }
      features = judged.select { |video, _| video["label"] == "features" }
      offered = features.select { |_, judgement| judgement.sure? || judgement.unsure? }
      Report.new(name: data.dig("creator", "name"), judged: judged.size, sure: sure.size, sure_right: sure.count { |video, _| video["label"] == "features" },
        features: features.size, offered: offered.size,
        wrong: sure.reject { |video, _| video["label"] == "features" }.map { |video, judgement| miss(video, judgement) },
        missed: (features - offered).map { |video, judgement| miss(video, judgement) })
    end

    sig { params(video: T::Hash[String, T.untyped], judgement: Evidence::Judgement).returns(Miss) }
    def self.miss(video, judgement)
      Miss.new(title: video.fetch("title"), channel: video.fetch("channel_title"), label: video.fetch("label"), role: judgement.role.serialize,
        score: judgement.score)
    end
    private_class_method :miss
  end
end
