# typed: strict
# frozen_string_literal: true

module Creators
  # Weighs everything found for a creator (PROPOSAL §5.6), again each time
  # there's more to go on: a name learned or a channel hidden changes what
  # the rest are. The evidence speaks first. The household's model is only
  # asked about what that leaves unsure, and its answer can set a video
  # aside or bring it forward, never make it sure. Their voice in it can
  # (Creators::Voice). What a person said about
  # a video settles it, and what's been learned from them (Creators::Teacher)
  # has the last word on the rest.
  class Judge
    extend T::Sig

    # What a model's answer is worth: short of Evidence::SURE until it has
    # been measured on videos people have judged.
    MODEL_YES = 0.8
    MODEL_NO = 0.2
    # The share of a channel's videos that decides what sort it is.
    MOSTLY = 0.5
    # Kept to be shown under "talking about them"; under this it's nothing.
    WORTH_KEEPING = 0.2
    BATCH = 1000
    # Under this a trained model sets a video aside; under half it only
    # takes back being sure.
    LEARNED_NO = 0.25
    DOUBTED = 0.7
    # Over this it can make one sure, if it has earned that: this many
    # examples, and this often right on ones it hadn't seen.
    LEARNED_YES = 0.85
    EARNED = 30
    TRUSTED = 0.9

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
      @subject = T.let(creator.as_subject, Subject)
      @told = T.let(CreatorVerdict.unscoped.where(creator_id: creator.id).index_by(&:youtube_id), T::Hash[String, CreatorVerdict])
      models = CreatorModel.unscoped.in_use.where(creator_id: creator.id).index_by(&:kind_enum)
      @match = T.let(models[CreatorModel::Kind::Match], T.nilable(CreatorModel))
      @taste = T.let(models[CreatorModel::Kind::Taste], T.nilable(CreatorModel))
    end

    sig { void }
    def call
      @creator.channels.includes(:videos).find_each { |channel| judge(channel) }
      Moments.new(@creator).call
    end

    private

    sig { params(channel: CreatorChannel).void }
    def judge(channel)
      channel.role = Role::Official.serialize if @subject.channel_ids.include?(channel.youtube_id)
      profile = channel.profile
      verdicts = channel.videos.to_h { |video| [ video, settle(video, hear(video, weigh(video, Evidence.judge(@subject, video.as_item, profile)))) ] }
      gone, kept = verdicts.partition { |video, verdict| verdict.score < WORTH_KEEPING && !video.ignored && !@told.key?(video.youtube_id) }
      CreatorVideo.where(id: gone.map { |video, _| video.id }).delete_all if gone.any?
      save(kept.to_h)
      place(channel, kept.map(&:last))
    end

    sig { params(video: CreatorVideo, verdict: Evidence::Judgement).returns(Evidence::Judgement) }
    def weigh(video, verdict)
      said = video.model_score
      return verdict if said.nil? || !verdict.unsure?

      if said >= MODEL_YES
        role = video.model_role_enum || verdict.role
        role = verdict.role unless role.features? && verdict.role != Role::FullStream
        Evidence::Judgement.new(role: role, score: [ verdict.score, MODEL_YES ].max, reasons: verdict.reasons + [ reason("Your household's model thinks they're in it") ])
      elsif said <= MODEL_NO
        about = video.model_role_enum == Role::About
        Evidence::Judgement.new(role: about ? Role::About : Role::Unrelated, score: MODEL_NO,
          reasons: verdict.reasons + [ reason(about ? "Your household's model thinks it's about them, without them" : "Your household's model doesn't think it's them") ])
      else
        verdict
      end
    end

    # Heard is sure. Not heard says nothing.
    sig { params(video: CreatorVideo, verdict: Evidence::Judgement).returns(Evidence::Judgement) }
    def hear(video, verdict)
      return verdict unless Voice.heard?(video.voice_share) && verdict.unsure? && verdict.role.features?

      Evidence::Judgement.new(role: verdict.role, score: Evidence::SURE,
        reasons: verdict.reasons + [ Evidence::Reason.new(kind: "voice", text: "Sounds like them for #{(video.voice_share.to_f * 100).round}% of it") ])
    end

    # What someone said about it, or what's been learned from what they said
    # about others. Their own channels are theirs whatever a model thinks;
    # only taste applies there.
    sig { params(video: CreatorVideo, verdict: Evidence::Judgement).returns(Evidence::Judgement) }
    def settle(video, verdict)
      video.hidden_by = nil
      told = @told[video.youtube_id]
      return said(told.reason_enum, verdict) if told

      verdict = learned(video, verdict) unless verdict.role == Role::Official
      video.taste_score = @taste&.chance(features(video, verdict))
      video.hidden_by ||= CreatorModel::Kind::Taste.serialize if video.taste_score.to_f.between?(0.0001, LEARNED_NO)
      verdict
    end

    sig { params(reason: CreatorVerdict::Reason, verdict: Evidence::Judgement).returns(Evidence::Judgement) }
    def said(reason, verdict)
      case reason.match
      when true
        role = verdict.role.features? ? verdict.role : Role::Guest
        Evidence::Judgement.new(role: role, score: 1.0, reasons: verdict.reasons + [ Evidence::Reason.new(kind: "verdict", text: "You said this is them") ])
      when false
        about = reason == CreatorVerdict::Reason::OnlyMentioned
        Evidence::Judgement.new(role: about ? Role::About : Role::Unrelated, score: about ? WORTH_KEEPING : 0.0,
          reasons: verdict.reasons + [ Evidence::Reason.new(kind: "verdict", text: about ? "You said it only mentions them" : "You said this isn't them") ])
      else verdict
      end
    end

    sig { params(video: CreatorVideo, verdict: Evidence::Judgement).returns(Evidence::Judgement) }
    def learned(video, verdict)
      model = @match
      return verdict if model.nil? || verdict.score < Evidence::UNSURE

      chance = model.chance(features(video, verdict))
      if chance <= LEARNED_NO
        video.hidden_by = CreatorModel::Kind::Match.serialize
        with(verdict, verdict.score, "Like ones you said aren't them")
      elsif chance < 0.5 && verdict.sure?
        with(verdict, DOUBTED, "A little like ones you said aren't them")
      elsif chance >= LEARNED_YES && verdict.unsure? && verdict.role.features? && model.examples >= EARNED && model.right >= TRUSTED
        with(verdict, Evidence::SURE, "Like ones you said are them")
      else verdict
      end
    end

    sig { params(verdict: Evidence::Judgement, score: Float, text: String).returns(Evidence::Judgement) }
    def with(verdict, score, text)
      Evidence::Judgement.new(role: verdict.role, score: score, reasons: verdict.reasons + [ Evidence::Reason.new(kind: "learned", text: text) ])
    end

    sig { params(video: CreatorVideo, verdict: Evidence::Judgement).returns(T::Hash[String, Float]) }
    def features(video, verdict) = Features.of(video, role: verdict.role, score: verdict.score, reasons: verdict.reasons.map(&:kind))

    sig { params(text: String).returns(Evidence::Reason) }
    def reason(text) = Evidence::Reason.new(kind: "model", text: text)

    sig { params(verdicts: T::Hash[CreatorVideo, Evidence::Judgement]).void }
    def save(verdicts)
      changed = verdicts.filter_map do |video, verdict|
        video.assign_attributes(role: verdict.role.serialize, score: verdict.score, reasons: verdict.reasons.map(&:as_row))
        next unless video.changed?

        video.attributes.symbolize_keys.merge(updated_at: Time.current)
      end
      changed.each_slice(BATCH) { |rows| CreatorVideo.upsert_all(rows, unique_by: %i[creator_id youtube_id], update_only: %i[role score reasons taste_score hidden_by]) } # rubocop:disable Rails/SkipsModelValidations
    end

    # What a channel is, from its profile and what was found on it.
    sig { params(channel: CreatorChannel, verdicts: T::Array[Evidence::Judgement]).void }
    def place(channel, verdicts)
      role, score, why = sort(channel, verdicts)
      channel.assign_attributes(role: role.serialize, score: score, reasons: why.map(&:as_row))
      unless channel.rule_by_hand
        channel.rule = (role == Role::Official ? CreatorChannel::Rule::Get : CreatorChannel::Rule::Ask).serialize
      end
      channel.save! if channel.changed?
    end

    sig { params(channel: CreatorChannel, verdicts: T::Array[Evidence::Judgement]).returns([ Role, Float, T::Array[Evidence::Reason] ]) }
    def sort(channel, verdicts)
      said = ->(kind, text) { Evidence::Reason.new(kind: kind, text: text) }
      return [ Role::Official, 1.0, [ said.call("own_channel", "One of their own channels") ] ] if @subject.channel_ids.include?(channel.youtube_id)

      profile = channel.profile
      why = profile.hosted ? [ said.call("host", "The channel's own description names them") ] : []
      if profile.dedicated?
        why.unshift(Evidence.channel_reason(profile))
        role = if share(channel.videos.to_a) { |video| Evidence.full_stream?(video.title, video.duration) } >= MOSTLY then Role::FullStream
        elsif !profile.credits? && share(channel.videos.to_a) { |video| Evidence::ABOUT.match?(video.title) } >= MOSTLY then Role::About
        else Role::Clips
        end
        return [ role, [ profile.linked, profile.named ].max, why ]
      end

      showing = verdicts.select { |verdict| verdict.score >= Evidence::UNSURE && verdict.role.features? }
      if showing.any?
        why << said.call("appears", showing.one? ? "One video looks like an appearance" : "#{showing.size} videos look like appearances")
        return [ Role::Guest, T.must(showing.map(&:score).max), why ]
      end
      return [ Role::Guest, 0.6, why ] if profile.hosted
      return [ Role::About, WORTH_KEEPING, [ said.call("about", "Videos that talk about them") ] ] if verdicts.any? { |verdict| verdict.role == Role::About }

      [ Role::Unrelated, 0.0, [] ]
    end

    sig { params(videos: T::Array[CreatorVideo], block: T.proc.params(video: CreatorVideo).returns(T::Boolean)).returns(Float) }
    def share(videos, &block) = videos.empty? ? 0.0 : videos.count(&block).to_f / videos.size
  end
end
