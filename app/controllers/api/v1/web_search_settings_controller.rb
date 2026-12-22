# typed: strict
# frozen_string_literal: true

module Api
  module V1
    # Settings › Integrations › Web search (PROPOSAL §5.6): the SearXNG
    # creators are looked up with.
    class WebSearchSettingsController < IntegrationSettingsController
      private

      sig { returns(T.untyped) }
      def setting_class = WebSearchSetting

      sig { returns(T::Hash[String, T.untyped]) }
      def permitted = params.require(:web_search_setting).permit(:url, :enabled).to_h

      sig { params(setting: T.untyped).returns(T::Hash[Symbol, T.untyped]) }
      def json_for(setting) = IntegrationSettingSerializer.web_search_json(setting)

      sig { params(setting: T.untyped).returns(T.untyped) }
      def client(setting) = WebSearch.new(setting)

      sig { returns(String) }
      def unsaved_message = "Save SearXNG's address first."
    end
  end
end
