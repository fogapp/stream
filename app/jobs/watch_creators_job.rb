# typed: strict
# frozen_string_literal: true

# A round of looking for creators' videos (Creators::Rounds, PROPOSAL §5.6):
# every five minutes, and as soon as somebody asks. One at a time for the
# whole server, and one that's asked for during a round isn't needed: the
# round picks it up, or the next does.
class WatchCreatorsJob < ApplicationJob
  extend T::Sig

  queue_as :sync
  limits_concurrency to: 1, key: "creator_rounds", duration: 30.minutes, on_conflict: :discard

  sig { void }
  def perform = Creators::Rounds.new.call
end
