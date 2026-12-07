# typed: strict
# frozen_string_literal: true

module Channels
  # What a finished video offers over its last frame (PROPOSAL §5.4): one
  # more from the same channel, and a few from other channels — what this
  # profile hasn't finished first. Off in Settings › YouTube, there's none.
  module EndScreen
    extend T::Sig

    OTHERS = 3

    # `more` and `related` are what the watch page already found: the
    # channel's newest (unfinished first), and the nearest by tags and words.
    # `cards` is the page's, primed with them and the profile's states.
    sig do
      params(video: Video, more: T::Array[Video], related: T::Array[Video], cards: Viewing::Cards)
        .returns(T.nilable(T::Hash[Symbol, T.untyped]))
    end
    def self.json(video, more:, related:, cards:)
      return nil unless AppSetting.cached.youtube_end_screen

      done = ->(candidate) { cards.state(candidate)&.completed? || false }
      same = more.find { |candidate| !done.call(candidate) } || more.first
      others = related.reject { |candidate| candidate.channel_id == video.channel_id }
        .sort_by { |candidate| done.call(candidate) ? 1 : 0 }.first(OTHERS)
      # Nothing near enough yet (a new library, untagged videos): the newest
      # this profile hasn't finished, from anywhere else.
      if others.size < OTHERS
        filler = Catalog.watchable_videos(Video.where.not(channel_id: video.channel_id).where.not(id: others.map(&:id)))
          .where.not(id: WatchState.finished(cards.profile, "Video").select(:playable_id))
          .order(Arel.sql("upload_date DESC NULLS LAST, created_at DESC, id")).limit(OTHERS - others.size).includes(:channel).to_a
        cards.prime(filler)
        others += filler
      end

      shown = [ same, *others ].compact.map { |each| cards.card(each) }
      { next: same && shown.first, others: same ? shown.drop(1) : shown }
    end
  end
end
