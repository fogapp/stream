# typed: strict
# frozen_string_literal: true

module Creators
  # Asks the household's own model about the videos the evidence left
  # unsure (PROPOSAL §5.6). Its answers are kept on the row for Judge to
  # weigh. With no think, or its machines away, they wait, and the page
  # says they haven't been judged.
  class ModelJudge
    extend T::Sig

    # A run's worth; the rest wait for the next hour.
    MOST = 60
    ROLES = T.let({
      "clips" => "a clip, edit or compilation cut from the person's own streams or videos",
      "guest" => "the person appears in it: a guest, an interview, a game or show together",
      "about" => "somebody else talking about the person, who isn't in it",
      "unrelated" => "it has nothing to do with this person"
    }.freeze, T::Hash[String, String])

    sig { params(creator: Creator, models: Think::Models).void }
    def initialize(creator, models: Think::Models.new)
      @creator = creator
      @models = models
    end

    # How many were asked about.
    sig { returns(Integer) }
    def call
      return 0 unless Think::Models.configured?

      asked = 0
      @creator.videos.offered.unsure.where(model_asked_at: nil).includes(:creator_channel).order(published_at: :desc).limit(MOST).each do |video|
        answer(video)
        asked += 1
      end
      asked
    rescue Think::Models::Error => e
      Rails.logger.info("creators: think didn't answer: #{e.message}")
      asked || 0
    end

    private

    sig { params(video: CreatorVideo).void }
    def answer(video)
      said = @models.decide(state(video), {
        "in_it" => Think::Models::Question.new(instructions: "Is #{@creator.name}, the person described, seen or heard in this video?"),
        "what" => Think::Models::Question.new(instructions: "What is this video to #{@creator.name}?", choices: ROLES)
      })
      role = said["what"]&.max_by(&:last)&.first
      video.update!(model_score: said.dig("in_it", "yes"), model_role: role, model_asked_at: Time.current)
    end

    # Titles and descriptions are other people's words: data to weigh, set
    # out as such, for a model that can only answer with a likelihood.
    sig { params(video: CreatorVideo).returns(String) }
    def state(video)
      channel = T.must(video.creator_channel)
      <<~STATE
        The person: #{@creator.name}#{" (#{@creator.real_name})" if @creator.real_name}
        About them: #{@creator.bio.to_s.squish.truncate(400)}
        What their own videos are about: #{@creator.topics.first(15).join(", ")}

        The video's title: #{video.title}
        Its channel: #{channel.title}
        About the channel: #{channel.description.to_s.squish.truncate(200)}
        Its length: #{video.duration ? "#{(video.duration.to_f / 60).round} minutes" : "unknown"}
        Its description: #{video.description.to_s.squish.truncate(600)}
      STATE
    end
  end
end
