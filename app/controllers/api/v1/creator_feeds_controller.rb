# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # Creators for whoever's watching (PROPOSAL §5.6): who there's something
    # of, and their videos in the library. Finding and choosing them is
    # CreatorsController's, and an admin's.
    class CreatorFeedsController < BaseController
      finds :creator, from: -> { T.unsafe(self).reachable }
      skip_before_action :set_creator, only: :index

      sig { void }
      def index
        creators = reachable.order(Arel.sql("lower(name)")).to_a
        render json: CreatorSerializer.feeds_json(current_profile!, creators)
      end

      sig { void }
      def show
        render json: CreatorSerializer.feed_json(current_profile!, creator)
      end

      # ?role=&unwatched= — their videos, newest first.
      sig { void }
      def videos
        scope = Creators::Feed.videos([ creator.id ], role: params[:role].to_s)
        scope = scope.where.not(id: WatchState.finished(current_profile!, "Video").select(:playable_id)) if bool_param(:unwatched)
        page = paginate(scope.order(Arel.sql(Creators::Feed::NEWEST)), default_per: 60).includes(:channel).to_a
        render json: CreatorSerializer.feed_videos_json(current_profile!, creator, page)
      end

      sig { void }
      def follow
        CreatorFollow.find_or_create_by!(profile: current_profile!, creator: creator)
        render json: { followed: true }
      rescue ActiveRecord::RecordNotUnique
        render json: { followed: true }
      end

      sig { void }
      def unfollow
        CreatorFollow.where(profile: current_profile!, creator: creator).delete_all
        render json: { followed: false }
      end

      protected

      # Someone nothing's been downloaded of is only an admin's to see, on a
      # profile that runs things.
      sig { returns(T.untyped) }
      def reachable
        current_user!.admin? && !current_profile!.kid? ? Creator.all : Creators::Feed.watchable
      end
    end
  end
end
