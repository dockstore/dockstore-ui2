#!/bin/bash
set -o errexit
set -o pipefail
set -o nounset
set -o xtrace

GENERATOR_VERSION="4.3.0"
BASE_PATH="https://raw.githubusercontent.com/dockstore/dockstore/$npm_package_config_webservice_version"
# DOCKSTORE-2428 - demo how to add new workflow language, generate from local copy of swagger
# Uncomment this to use your local copy of swagger instead
# BASE_PATH="../dockstore"


# The generator jar is cached outside the repo (keyed by version), and downloaded to a temp file first so an interrupted
# download can't leave a truncated jar behind. Retries cover transient errors such as Maven Central's HTTP 429 rate limit.
GENERATOR_JAR_DIR="${OPENAPI_GENERATOR_CACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/dockstore-ui2}"
GENERATOR_JAR="${GENERATOR_JAR_DIR}/openapi-generator-cli-${GENERATOR_VERSION}.jar"
if [ ! -s "${GENERATOR_JAR}" ]; then
        mkdir -p "${GENERATOR_JAR_DIR}"
        wget --no-verbose --timeout=30 --tries=5 --waitretry=15 --retry-connrefused --retry-on-http-error=429,500,502,503,504 \
                "https://repo.maven.apache.org/maven2/org/openapitools/openapi-generator-cli/${GENERATOR_VERSION}/openapi-generator-cli-${GENERATOR_VERSION}.jar" \
                -O "${GENERATOR_JAR}.tmp"
        mv "${GENERATOR_JAR}.tmp" "${GENERATOR_JAR}"
fi
rm -Rf src/app/shared/openapi

# Where to get the openapi.yaml from: release (GitHub tag), snapshot (artifactory snapshot) or image (quay.io image)
WEBSERVICE_SOURCE="${npm_package_config_webservice_source:-release}"
case "$WEBSERVICE_SOURCE" in
snapshot)
        # note that -DremoteRepositories=github-packages:https://maven.pkg.github.com/dockstore/dockstore also works with the right credentials, loaded as -s .github/snapshot-mvn-settings.xml
        ./mvnw dependency:get -DremoteRepositories="https://artifacts.oicr.on.ca/artifactory/collab-snapshot" -Dartifact="io.dockstore:dockstore-webservice:${npm_package_config_webservice_version_prefix}-SNAPSHOT:openapi.yaml:dist" -Dtransitive=false --batch-mode -ntp
	      ./mvnw dependency:copy  -Dartifact="io.dockstore:dockstore-webservice:${npm_package_config_webservice_version_prefix}-SNAPSHOT:openapi.yaml:dist" -DoutputDirectory=. -Dmdep.useBaseVersion=true -batch-mode -ntp
        OPENAPI_PATH=dockstore-webservice-${npm_package_config_webservice_version_prefix}-SNAPSHOT-dist.openapi.yaml
        ;;
release)
        OPENAPI_PATH="${BASE_PATH}""/dockstore-webservice/src/main/resources/openapi3/openapi.yaml"
        ;;
image)
        # the webservice jar bundles the same openapi.yaml that is in the source tree
        EXTRACT_DIR=$(mktemp -d)
        trap 'rm -rf "$EXTRACT_DIR"' EXIT
        "$(dirname "$0")/extract-webservice-jar-from-image.sh" "quay.io/dockstore/dockstore-webservice:${npm_package_config_webservice_image_tag:-${npm_package_config_webservice_version}}" "${EXTRACT_DIR}/dockstore-webservice.jar"
        (cd "$EXTRACT_DIR" && jar xf dockstore-webservice.jar openapi3/openapi.yaml)
        OPENAPI_PATH="${EXTRACT_DIR}/openapi3/openapi.yaml"
        ;;
*)
        echo "Unknown config.webservice_source '$WEBSERVICE_SOURCE', expected one of: release, snapshot, image" >&2
        exit 1
        ;;
esac

java -jar "${GENERATOR_JAR}" generate -i "${OPENAPI_PATH}" -g typescript-angular -o src/app/shared/openapi -c swagger-config.json --skip-validate-spec

for file in src/app/shared/openapi/*.ts src/app/shared/openapi/**/*.ts; do
 echo "//@ts-nocheck" | cat - $file >> tmpFile && mv tmpFile $file
done
