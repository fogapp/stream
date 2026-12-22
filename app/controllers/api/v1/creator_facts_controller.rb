# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # What's known about a creator, corrected by a person (PROPOSAL §5.6):
    # added, changed, hidden or shown again. Whatever they say here, no
    # refresh writes over.
    class CreatorFactsController < BaseController
      before_action :require_admin!
      finds :creator, from: -> { Creator.all }, param: :creator_id

      sig { void }
      def create
        look_again Creators::FactEdits.new(creator).add(params.permit(:kind, :platform, :label, :value, :url).to_h.to_hash)
        render json: CreatorSerializer.detail_json(creator), status: :created
      rescue Creators::FactEdits::Refused, Youtube::Urls::Invalid, Youtube::YtDlp::Error => e
        render_errors(e.message)
      end

      sig { void }
      def update
        fact = creator.facts.find(params.require(:id))
        fact.hidden = bool_param(:hidden) if params.key?(:hidden)
        look_again Creators::FactEdits.new(creator).change(fact, params.permit(:value, :url, :label).to_h.to_hash)
        render json: CreatorSerializer.detail_json(creator)
      rescue Creators::FactEdits::Refused => e
        render_errors(e.message)
      end

      private

      # Another name, channel or account changes what's theirs. The next
      # scan sees to it when they aren't automatic.
      sig { params(fact: CreatorFact).void }
      def look_again(fact)
        case kind = fact.kind_enum
        when CreatorFact::Kind::Alias, CreatorFact::Kind::Channel, CreatorFact::Kind::Link
          DiscoverCreatorJob.perform_later(creator.id) if creator.discovered_at && Creators::Scan.automatic?
        when CreatorFact::Kind::Detail, CreatorFact::Kind::Article then nil
        else T.absurd(kind)
        end
      end
    end
  end
end
