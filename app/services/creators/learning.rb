# typed: strict
# frozen_string_literal: true

module Creators
  # How well Stream is doing at a creator, for the page to show (PROPOSAL
  # §5.6): what it thought of each video before someone said, against what
  # they said, month by month; and what its models have been worth.
  class Learning
    extend T::Sig

    RECENT = 20

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
    end

    sig { returns(T::Hash[Symbol, T.untyped]) }
    def call
      verdicts = CreatorVerdict.where(creator_id: @creator.id).order(updated_at: :desc).to_a
      {
        verdicts: verdicts.size, months: months(verdicts), models: CreatorModel::Kind.values.map { |kind| model(kind) }, voice: voice,
        recent: verdicts.first(RECENT).map do |verdict|
          { id: verdict.id, youtube_id: verdict.youtube_id, title: verdict.title, reason: verdict.reason_enum.serialize, at: verdict.updated_at, file_deleted: verdict.file_deleted }
        end
      }
    end

    private

    # nil without think, which does the listening.
    sig { returns(T.nilable(T::Hash[Symbol, T.untyped])) }
    def voice
      return nil unless Think::Models.configured?

      known = @creator.voice
      checked = @creator.videos.where.not(voice_checked_at: nil)
      {
        videos: known&.known? ? known.videos : 0, needed: Voice::LEARN_FROM.min, learned_at: known&.learned_at, last_error: known&.last_error,
        checked: checked.count, heard: checked.where(voice_share: Voice::SHARE..).count
      }
    end

    # Only what says whether it was them: Stream makes no other claim about
    # a video before it has a model for taste.
    sig { params(verdicts: T::Array[CreatorVerdict]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
    def months(verdicts)
      answered = verdicts.reject { |verdict| verdict.reason_enum.match.nil? }
      answered.group_by { |verdict| verdict.updated_at.strftime("%Y-%m") }.sort.last(Results::MONTHS).map do |month, said|
        { month: month, judged: said.size, right: said.count { |verdict| (verdict.match_said >= Evidence::UNSURE) == verdict.reason_enum.match } }
      end
    end

    sig { params(kind: CreatorModel::Kind).returns(T::Hash[Symbol, T.untyped]) }
    def model(kind)
      versions = CreatorModel.where(creator_id: @creator.id, kind: kind.serialize).order(:version).to_a
      current = versions.find(&:current)
      sides = Teacher.new(@creator).examples(kind).partition(&:yes).map(&:size)
      {
        kind: kind.serialize, version: current&.version, examples: current&.examples, right: current&.right, right_without: current&.right_without,
        hiding: @creator.videos.where(hidden_by: kind.serialize).count, latest: versions.last&.version, good: sides.first, bad: sides.last, needed: Teacher::ENOUGH,
        leans: current ? leans(current) : []
      }
    end

    # What counts most either way, in words where there are any.
    sig { params(model: CreatorModel).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
    def leans(model)
      weights = model.weights.reject { |name, _| name == Learner::BIAS || name == "score" || name.start_with?("evidence:", "role:") }
      strongest = weights.sort_by { |_, weight| -weight.abs }.first(8)
      channels = @creator.channels.where(id: strongest.filter_map { |name, _| name.delete_prefix("channel:") if name.start_with?("channel:") }).pluck(:id, :title).to_h
      strongest.filter_map do |name, weight|
        sort, what = name.split(":", 2)
        text = sort == "channel" ? channels[what] : what
        { sort: sort, text: text, good: weight.positive? } if text
      end
    end
  end
end
