# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # Asked every few seconds by every open tab (frontend
    # `useCatalogVersion`), so it is the sign-in and a cached count: the
    # version is household-wide, so whose profile is watching doesn't matter.
    class CatalogVersionController < BaseController
      skip_before_action :set_current_profile

      sig { void }
      def show
        render json: CatalogVersionSerializer.json(Viewing::Catalog.cached_version(current_household!))
      end
    end
  end
end
