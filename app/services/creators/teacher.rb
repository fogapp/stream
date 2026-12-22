# typed: strict
# frozen_string_literal: true

module Creators
  # Trains a creator's two models from what people said (PROPOSAL §5.6):
  # whether it's them, and whether it's wanted. A new version is measured
  # on verdicts held out of its training, and takes over only if it does
  # better there than no model at all, and at least as well as the one in
  # use on the verdicts given since that was trained.
  class Teacher
    extend T::Sig

    # Verdicts on each side before there's anything to learn.
    ENOUGH = 4
    # And new ones since the last version before trying again.
    MORE = 5
    FOLDS = 10
    # Better than nothing isn't enough: under this it's still mostly guessing.
    USEFUL = 0.7
    # What someone picked, or watched to the end, says yes more quietly.
    QUIET = 0.4
    MOST_QUIET = 200

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
    end

    # Whether a new version took over, or one stood down.
    sig { returns(T::Boolean) }
    def call = CreatorModel::Kind.values.map { |kind| teach(kind) }.any?

    sig { params(kind: CreatorModel::Kind).returns(T::Array[Learner::Example]) }
    def examples(kind)
      told = verdicts.filter_map do |verdict|
        yes = answer(kind, verdict.reason_enum)
        next if yes.nil?

        Learner::Example.new(features: verdict.features.transform_values(&:to_f), yes: yes, at: verdict.updated_at)
      end
      told + quiet
    end

    private

    sig { returns(T::Array[CreatorVerdict]) }
    def verdicts = @verdicts ||= T.let(CreatorVerdict.unscoped.where(creator_id: @creator.id).order(:updated_at).to_a, T.nilable(T::Array[CreatorVerdict]))

    sig { params(kind: CreatorModel::Kind, reason: CreatorVerdict::Reason).returns(T.nilable(T::Boolean)) }
    def answer(kind, reason)
      case kind
      when CreatorModel::Kind::Match then reason.match
      when CreatorModel::Kind::Taste then reason.taste
      else T.absurd(kind)
      end
    end

    sig { returns(T::Array[Learner::Example]) }
    def quiet
      @quiet ||= T.let(begin
        finished = WatchState.where(playable_type: "Video").where.not(completed_at: nil).select(:playable_id)
        watched = Video.unscoped.where(household_id: @creator.household_id, id: finished).where.not(youtube_id: nil).select(:youtube_id)
        chosen = @creator.downloads.where(by_hand: true).select(:youtube_id)
        @creator.videos.where(youtube_id: chosen).or(@creator.videos.where(youtube_id: watched)).where.not(youtube_id: verdicts.map(&:youtube_id))
          .order(:id).limit(MOST_QUIET).map { |video| Learner::Example.new(features: Features.of(video), yes: true, weight: QUIET) }
      end, T.nilable(T::Array[Learner::Example]))
    end

    sig { params(kind: CreatorModel::Kind).returns(T::Boolean) }
    def teach(kind)
      all = examples(kind)
      return false if [ true, false ].any? { |side| all.count { |example| example.yes == side } < ENOUGH }

      versions = CreatorModel.unscoped.where(creator_id: @creator.id, kind: kind.serialize)
      last = versions.order(:version).last
      return false if last && all.count { |example| (at = example.at) && at > last.created_at } < MORE

      guesses = held_out(all)
      without = all.map { |example| guess_without(kind, example) }
      right = right(all, guesses)
      right_without = right(all, without)
      current = versions.find_by(current: true)
      better = right > right_without && right >= USEFUL && (current.nil? || no_worse?(current, all, guesses))
      stands_down = !better && current && worse_than_nothing?(current, all, without)
      CreatorModel.transaction do
        current&.update!(current: false) if better || stands_down
        CreatorModel.create!(household_id: @creator.household_id, creator: @creator, kind: kind.serialize, version: (last&.version || 0) + 1, current: better,
          weights: Learner.train(all).weights, examples: all.size, right: right, right_without: right_without)
      end
      better || stands_down || false
    end

    # Each example's chance from a model that hasn't seen it.
    sig { params(all: T::Array[Learner::Example]).returns(T::Array[Float]) }
    def held_out(all)
      folds = [ all.size, FOLDS ].min
      # Dealt out a side at a time, so every fold trains on both.
      dealt = all.each_index.sort_by { |index| [ all.fetch(index).yes ? 0 : 1, index ] }.each_with_index.to_h { |index, place| [ index, place % folds ] }
      learners = (0...folds).map { |fold| Learner.train(all.each_with_index.reject { |_, index| dealt[index] == fold }.map(&:first)) }
      all.each_with_index.map { |example, index| T.must(learners[dealt.fetch(index)]).chance(example.features) }
    end

    # For whether it's them, the evidence alone; for taste, nothing says.
    sig { params(kind: CreatorModel::Kind, example: Learner::Example).returns(Float) }
    def guess_without(kind, example) = kind == CreatorModel::Kind::Match ? (example.features.fetch("score", 0.0) >= Evidence::UNSURE ? 1.0 : 0.0) : 1.0

    # The share right on each side, averaged: calling everything good is
    # half right, however few bad ones there are.
    sig { params(all: T::Array[Learner::Example], guesses: T::Array[Float]).returns(Float) }
    def right(all, guesses)
      sides = all.zip(guesses).group_by { |example, _| example.yes }.values
      sides.sum(0.0) { |side| side.count { |example, guess| (T.must(guess) >= 0.5) == example.yes }.to_f / side.size } / sides.size
    end

    sig { params(current: CreatorModel, all: T::Array[Learner::Example], guesses: T::Array[Float]).returns(T::Boolean) }
    def no_worse?(current, all, guesses)
      fresh = since(current, all)
      return true if fresh.empty?

      count_right(all, guesses, fresh) >= count_right(all, all.map { |example| current.chance(example.features) }, fresh)
    end

    sig { params(current: CreatorModel, all: T::Array[Learner::Example], without: T::Array[Float]).returns(T::Boolean) }
    def worse_than_nothing?(current, all, without)
      fresh = since(current, all)
      count_right(all, all.map { |example| current.chance(example.features) }, fresh) < count_right(all, without, fresh)
    end

    sig { params(current: CreatorModel, all: T::Array[Learner::Example]).returns(T::Array[Integer]) }
    def since(current, all) = all.each_index.select { |index| (at = all.fetch(index).at) && at > current.created_at }

    sig { params(all: T::Array[Learner::Example], guesses: T::Array[Float], places: T::Array[Integer]).returns(Integer) }
    def count_right(all, guesses, places) = places.count { |index| (guesses.fetch(index) >= 0.5) == all.fetch(index).yes }
  end
end
