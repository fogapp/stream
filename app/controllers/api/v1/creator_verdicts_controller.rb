# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # "This is a bad match" and "this is right" (PROPOSAL §5.6), and what
    # Stream has made of it.
    class CreatorVerdictsController < BaseController
      before_action :require_admin!
      finds :creator, from: -> { Creator.all }, param: :creator_id

      MOST_AT_ONCE = 200

      # How it's doing, and what's been said lately.
      sig { void }
      def index = render(json: Creators::Learning.new(creator).call)

      # What else would go: the rest of its channel, and others like it.
      sig { void }
      def preview
        video = creator.videos.find(params.require(:video_id))
        channel = video.creator_channel
        render json: {
          channel: { title: channel.title, videos: creator.videos.offered.where(creator_channel_id: channel.id, score: Creators::Evidence::UNSURE..).count },
          downloaded: YoutubeDownload.exists?(youtube_id: video.youtube_id, state: YoutubeDownload::State::Done.serialize),
          alike: CreatorResultSerializer.videos_json(creator, Creators::Verdicts.new(creator).alike(video))
        }
      end

      # { ids:, reason: }
      sig { void }
      def create
        reason = CreatorVerdict::Reason.try_deserialize(params[:reason].to_s)
        return render_errors("Say what's wrong with it") if reason.nil?

        videos = creator.videos.where(id: ids).includes(:creator_channel).to_a
        render json: { ids: Creators::Verdicts.new(creator).give(videos, reason, current_user!).map(&:id) }, status: :created
      end

      # { ids: } — of verdicts, taken back.
      sig { void }
      def undo
        Creators::Verdicts.new(creator).undo(CreatorVerdict.where(creator_id: creator.id, id: ids).to_a)
        head :no_content
      end

      private

      sig { returns(T::Array[String]) }
      def ids = Array(params[:ids]).first(MOST_AT_ONCE).map(&:to_s)
    end
  end
end
