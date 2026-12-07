# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # The dot on the sidebar's cog: what in Settings wants a look. A kid
    # profile has no Settings, so it gets nothing to answer.
    class SettingsAttentionController < BaseController
      before_action :require_grown_up!

      sig { void }
      def show
        render json: SettingsAttentionSerializer.json(SettingsAttention.for(admin: current_user!.admin?))
      end
    end
  end
end
