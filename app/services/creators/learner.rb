# typed: strict
# frozen_string_literal: true

module Creators
  # Logistic regression, small enough to train on a handful of verdicts in
  # this process (PROPOSAL §5.6): each feature's weight is something that
  # can be read, and the penalty on size keeps a few verdicts from saying
  # too much.
  class Learner
    extend T::Sig

    class Example < T::Struct
      const :features, T::Hash[String, Float]
      const :yes, T::Boolean
      const :weight, Float, default: 1.0
      const :at, T.nilable(ActiveSupport::TimeWithZone), default: nil
    end

    ROUNDS = 120
    STEP = 0.6
    PENALTY = 0.02
    BIAS = "always"

    sig { returns(T::Hash[String, Float]) }
    attr_reader :weights

    sig { params(weights: T::Hash[String, Float]).void }
    def initialize(weights = {})
      @weights = weights
    end

    sig { params(examples: T::Array[Example]).returns(Learner) }
    def self.train(examples)
      weights = Hash.new(0.0)
      balance = [ true, false ].to_h { |side| [ side, examples.select { |example| example.yes == side }.sum(&:weight) ] }
      # Each side counts the same however many there are of it.
      shares = examples.map { |example| example.weight / (2 * balance.fetch(example.yes)) }
      ROUNDS.times do
        slope = Hash.new(0.0)
        examples.each_with_index do |example, index|
          miss = (score(weights, example.features) - (example.yes ? 1 : 0)) * shares.fetch(index)
          slope[BIAS] += miss
          example.features.each { |name, much| slope[name] += miss * much }
        end
        slope.each { |name, by| weights[name] -= STEP * 4 * (by + (name == BIAS ? 0 : PENALTY * weights[name])) }
      end
      new(weights.transform_values { |weight| weight.round(4) })
    end

    sig { params(weights: T::Hash[String, Float], features: T::Hash[String, Float]).returns(Float) }
    def self.score(weights, features)
      total = weights.fetch(BIAS, 0.0) + features.sum { |name, much| weights.fetch(name, 0.0) * much }
      1 / (1 + Math.exp(-total.clamp(-30, 30)))
    end

    sig { params(features: T::Hash[String, Float]).returns(Float) }
    def chance(features) = self.class.score(@weights, features)
  end
end
