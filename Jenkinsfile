pipeline {
    // Le pipeline peut tourner sur n'importe quelle machine Jenkins disponible
    agent any

    environment {
        SERVICES = 'api-gateway order-service driver-service notification-service'
        // Le tag des images = le début du hash du commit
        TAG = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()
    }

    stages {
        // Jenkins a déjà récupéré le code du dépôt : on vérifie seulement lequel
        stage('Checkout') {
            steps {
                sh 'git log -1 --oneline'
            }
        }

        // Une image par microservice
        stage('Build') {
            steps {
                sh '''
                    for s in $SERVICES; do
                        docker build -t "delivery/$s:$TAG" -f "$s/Dockerfile" .
                    done
                    docker images | grep "$TAG"
                '''
            }
        }
    }
}
