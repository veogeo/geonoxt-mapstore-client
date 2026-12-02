/**
 * Use the configured OIDC access token for both GeoNode account lookup and
 * GeoServer requests. The active provider is selected by the public config.
 */
export const getOidcAccountInfo = async(oidcConfig, getOidcAccessToken, getUserInfo) => {
    const token = await getOidcAccessToken(oidcConfig, { allowSilentAuthorization: true });
    if (!token?.access_token) return null;

    const userInfo = await getUserInfo(token.access_token).catch(() => null);
    if (!userInfo) return null;

    const { preferred_username: username, sub } = userInfo;
    const pk = Number.isNaN(Number(sub)) ? sub : Number(sub);
    const accountInfo = {
        ...userInfo,
        pk,
        username,
        // TODO: remove when the href is provided by the server
        hrefProfile: `/people/profile/${username}/`
    };
    accountInfo.access_token = token.access_token;
    accountInfo.oidc_config = oidcConfig;
    return accountInfo;
};
