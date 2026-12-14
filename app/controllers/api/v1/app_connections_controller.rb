# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # The other apps on this fog that Stream can be connected to, so
    # Settings › Integrations can offer the connection where a person looks
    # for it (fog:docs/integrations-contract.md, "From an app's own pages").
    # Fog names them and says where an operator connects each; connecting
    # stays fog's to do. Outside fog, or on a fog too old to say, the list
    # is empty and the cards read as they always have.
    class AppConnectionsController < BaseController
      before_action :require_admin!

      sig { void }
      def index
        render json: AppConnectionSerializer.list_json(Fog::Api.new.integrations(person: fog_address) || [])
      end

      private

      # Who is asking, as fog knows them: fog leaves the link out for anyone
      # who isn't its operator. An admin who signed in some other way is
      # nobody to fog.
      sig { returns(String) }
      def fog_address
        issuer = FogClient::Signin.config&.issuer
        return "" if issuer.nil?

        current_user!.identities.find_by(issuer: issuer)&.subject.to_s
      end
    end
  end
end
