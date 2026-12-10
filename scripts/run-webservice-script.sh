#!/bin/bash
set -o errexit
set -o pipefail
set -o nounset
set -o xtrace
# Where to get the webservice jar from: release (artifactory release), snapshot (artifactory snapshot) or image (quay.io image)
WEBSERVICE_SOURCE="${npm_package_config_webservice_source:-release}"
case "$WEBSERVICE_SOURCE" in
snapshot)
   # note that -DremoteRepositories=github-packages:https://maven.pkg.github.com/dockstore/dockstore also works with the right credentials, loaded as -s .github/snapshot-mvn-settings.xml
  ./mvnw dependency:get -DremoteRepositories="https://artifacts.oicr.on.ca/artifactory/collab-snapshot" -Dartifact="io.dockstore:dockstore-webservice:${npm_package_config_webservice_version_prefix}-SNAPSHOT" -Dtransitive=false --batch-mode -ntp
  ./mvnw dependency:copy  -Dartifact="io.dockstore:dockstore-webservice:${npm_package_config_webservice_version_prefix}-SNAPSHOT" -DoutputDirectory=. -Dmdep.useBaseVersion=true -batch-mode -ntp
	JAR_PATH=dockstore-webservice-${npm_package_config_webservice_version_prefix}-SNAPSHOT.jar
	mv "$JAR_PATH" dockstore-webservice.jar
	;;
release)
	JAR_PATH="https://artifacts.oicr.on.ca/artifactory/collab-release/io/dockstore/dockstore-webservice/${npm_package_config_webservice_version}/dockstore-webservice-${npm_package_config_webservice_version}.jar"
	wget -O dockstore-webservice.jar --no-verbose --tries=10 ${JAR_PATH}
	;;
image)
	"$(dirname "$0")/extract-webservice-jar-from-image.sh" "quay.io/dockstore/dockstore-webservice:${npm_package_config_webservice_image_tag:-${npm_package_config_webservice_version}}" dockstore-webservice.jar
	;;
*)
	echo "Unknown config.webservice_source '$WEBSERVICE_SOURCE', expected one of: release, snapshot, image" >&2
	exit 1
	;;
esac

chmod u+x dockstore-webservice.jar
psql -h localhost -c "create user dockstore with password 'dockstore' createdb;" -U postgres
psql -h localhost -c "ALTER USER dockstore WITH superuser;" -U postgres
psql -h localhost -c 'create database webservice_test with owner = dockstore;' -U postgres
psql -h localhost -f test/${DB_DUMP:-db_dump.sql} webservice_test -U postgres
java -jar dockstore-webservice.jar db migrate -i 1.5.0,1.6.0,1.7.0,add_service_1.7.0,1.8.0,1.9.0,1.10.0,alter_test_user_1.10.2,1.11.0,1.12.0,1.13.0,1.14.0,add_notebook_1.14.0,1.15.0,1.16.0,1.17.0,1.18.0,1.19.0,1.20.0 test/web.yml
