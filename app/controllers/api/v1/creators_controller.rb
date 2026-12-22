# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # Creators (PROPOSAL §5.6): the people whose videos the household wants,
    # who they are, and what was found out about them. Admins only: a
    # creator is something Stream looks for and may fetch.
    class CreatorsController < BaseController
      before_action :require_admin!
      finds :creator, from: -> { Creator.all }
      skip_before_action :set_creator, only: %i[index create search scan]
      # Looking someone up keeps nothing: a read token may ask.
      allow_read_scope :search

      sig { void }
      def index
        creators = Creator.order(Arel.sql("lower(name)")).to_a
        render json: CreatorSerializer.list_json(current_profile!, creators)
      end

      sig { void }
      def show
        render json: CreatorSerializer.detail_json(creator)
      end

      # { q } → who that might be: a name, or a channel's link.
      sig { void }
      def search
        answer = Creators::IdentitySearch.new.call(params.require(:q).to_s.first(200))
        render json: CreatorSerializer.answer_json(answer)
      rescue Youtube::Urls::Invalid, Youtube::YtDlp::Error => e
        render_errors(e.message)
      end

      # The card someone picked: { name, wikidata_id, channel_ids }. Only
      # who it is comes from the browser; what's known is asked again.
      sig { void }
      def create
        added = Creators::Adder.call(current_household!, name: params.require(:name).to_s, wikidata_id: params[:wikidata_id].presence&.to_s,
          channel_ids: Array(params[:channel_ids]).map(&:to_s))
        render json: CreatorSerializer.detail_json(added), status: :created
      rescue Creators::Adder::Refused => e
        render_errors(e.message)
      end

      # A field someone writes is theirs from then on; { unlock: [field] }
      # hands it back to the next refresh.
      sig { void }
      def update
        changes = params.permit(:name, :real_name, :bio).to_h.transform_values { |value| value.to_s.strip.presence }
        locked = (creator.locked_fields | changes.keys) - Array(params[:unlock]).map(&:to_s)
        settings = params.permit(:disk_budget_gb, :get_shorts).to_h.symbolize_keys
        return render_errors(creator.errors.full_messages) unless creator.update(**changes.symbolize_keys, **settings, locked_fields: locked)

        FetchForCreatorJob.perform_later(creator.id) if settings.any?
        show
      end

      sig { void }
      def destroy
        # What was downloaded stays, on channels the list shows from now on.
        Channel.where(id: creator.downloads.select(:channel_id)).update_all(for_creator: false) # rubocop:disable Rails/SkipsModelValidations
        creator.destroy!
        head :no_content
      end

      # Look across YouTube for them now, automatic or not.
      sig { void }
      def discover
        Creators::Scan.ask(Creator.where(id: creator.id))
        head :accepted
      end

      # The same for everyone who's been looked up, one after another.
      sig { void }
      def scan
        Creators::Scan.ask(Creator.where.not(identified_at: nil).order(Arel.sql("discovered_at NULLS FIRST")))
        render json: Creators::Scan.status, status: :accepted
      end

      # Someone has looked at the page: what's found from here on is new.
      sig { void }
      def seen
        creator.update!(seen_at: Time.current)
        head :no_content
      end

      sig { void }
      def refresh
        IdentifyCreatorJob.perform_later(creator.id)
        head :accepted
      end
    end
  end
end
