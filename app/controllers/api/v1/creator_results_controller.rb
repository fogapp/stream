# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # What was found for a creator (PROPOSAL §5.6): the channels they're on
    # and the videos there, to look through, include and set aside.
    class CreatorResultsController < BaseController
      before_action :require_admin!
      finds :creator, from: -> { Creator.all }, param: :creator_id

      MOST_AT_ONCE = 500

      sig { void }
      def channels
        rows = creator.channels.worth_showing.order(score: :desc, subscribers: :desc).to_a
        render json: CreatorResultSerializer.channels_json(creator, rows)
      end

      # What including some channels would download, for each way to do it.
      sig { void }
      def estimate = render(json: Creators::Acquirer.new(creator).choices(ids))

      # { ids:, rule:, since: } — include, ask about, or ignore some
      # channels. `since` is how far back an included one goes: only what's
      # new, unless it says.
      sig { void }
      def update_channels
        rule = CreatorChannel::Rule.try_deserialize(params[:rule].to_s)
        return render_errors("Say what to do with them") if rule.nil?

        since = params[:since].presence || "new"
        return render_errors("Say how far back to go") unless Creators::Acquirer::SINCE.key?(since)

        get = rule == CreatorChannel::Rule::Get
        creator.channels.where(id: ids).find_each do |channel|
          channel.update!(rule: rule.serialize, rule_by_hand: true, get_since: get ? Creators::Acquirer.since(since) : nil)
        end
        Creators::Acquirer.new(creator).call_off(ids) unless get
        FetchForCreatorJob.perform_later(creator.id) if get
        channels
      end

      # { ids:, preferred: } — whose cut to keep when several have one moment.
      sig { void }
      def prefer_channels
        return render_errors("Say whether to prefer them") unless params.key?(:preferred)

        creator.channels.where(id: ids).update_all(preferred: bool_param(:preferred), updated_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
        channels
      end

      sig { void }
      def videos
        scope = Creators::Results.new(creator).videos(section: params[:section].to_s, role: params[:role].to_s, length: params[:length].to_s,
          days: params[:days].presence&.to_i, channel_id: params[:channel_id].presence, sort: params[:sort].to_s)
        render json: CreatorResultSerializer.videos_json(creator, paginate(scope, default_per: 60, max_per: 200).includes(:creator_channel).to_a)
      end

      # { ids:, ignored: } — set some videos aside, or bring them back.
      sig { void }
      def update_videos
        return render_errors("Say what to do with them") unless params.key?(:ignored)

        ignored = bool_param(:ignored)
        bring_back unless ignored
        creator.videos.where(id: ids).update_all(ignored: ignored, updated_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
        head :no_content
      end

      # { ids: } — download these, whatever they are.
      sig { void }
      def pick
        creator.videos.where(id: ids).update_all(picked_at: Time.current, ignored: false, updated_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
        FetchForCreatorJob.perform_later(creator.id)
        head :accepted
      end

      # { ids: } — not after all: whatever of them hasn't started.
      sig { void }
      def unpick
        Creators::Acquirer.new(creator).unpick(ids)
        head :no_content
      end

      private

      # One a person called a bad match is taken back; one a model hid was
      # right after all, which is worth telling it.
      sig { void }
      def bring_back
        videos = creator.videos.where(id: ids).includes(:creator_channel).to_a
        verdicts = Creators::Verdicts.new(creator)
        told = CreatorVerdict.where(creator_id: creator.id, youtube_id: videos.map(&:youtube_id)).select(&:bad?)
        verdicts.undo(told) if told.any?
        hidden = videos.select(&:hidden_by)
        verdicts.give(hidden, CreatorVerdict::Reason::Good, current_user!) if hidden.any?
      end

      sig { returns(T::Array[String]) }
      def ids = Array(params[:ids]).first(MOST_AT_ONCE).map(&:to_s)
    end
  end
end
