# typed: strict
# frozen_string_literal: true

# Episodes often land before TMDB has written them up: a weekly show's file
# arrives within hours of airing, and TMDB has no entry yet, or a placeholder
# with no overview or still. Nothing fails, so nothing used to ask again.
#
# This asks again for the season of any episode whose file arrived recently
# and whose details are still thin, at widening gaps after the file arrived
# (AFTER), then leaves it to "Refresh from TMDB". The file's arrival is the
# clock, not the episode row's: TMDB lists episodes weeks ahead, so the row
# is often far older than the file. Fans out only.
class RetryEpisodeDetailsJob < ApplicationJob
  extend T::Sig

  queue_as :default
  limits_concurrency to: 1, key: "retry_episode_details"

  # How long after a file arrived each look comes.
  AFTER = T.let([ 1.hour, 3.hours, 6.hours, 12.hours, 1.day, 2.days, 4.days, 7.days, 14.days ].freeze, T::Array[ActiveSupport::Duration])
  # How often this runs (config/recurring.yml): a file is due on the one run
  # that follows each of its looks, so the two must agree.
  EVERY = T.let(1.hour, ActiveSupport::Duration)
  BATCH = 200

  THIN = "episodes.tmdb_id IS NULL OR episodes.title IS NULL OR episodes.overview IS NULL OR episodes.still_path IS NULL"

  sig { returns(T.untyped) }
  def self.due
    now = Time.current
    arrived = AFTER.map { |gap| Edition.where(created_at: (now - gap - EVERY)..(now - gap)) }.reduce(:or)
    Episode.unscoped
      .joins("INNER JOIN shows ON shows.id = episodes.show_id")
      .where(shows: { match_state: Matchable::State::Matched.serialize }).where.not(shows: { tmdb_id: nil })
      .where(THIN)
      .where(id: arrived.where(playable_type: "Episode").select(:playable_id))
  end

  # One episode stands for its season: refreshing it reads the whole season.
  sig { void }
  def perform
    ids = self.class.due.order(:show_id, :season_number).limit(BATCH)
      .pluck(Arel.sql("DISTINCT ON (episodes.show_id, episodes.season_number) episodes.id"))
    ActiveJob.perform_all_later(ids.map { |id| RefreshMetadataJob.new("Episode", id) })
  end
end
