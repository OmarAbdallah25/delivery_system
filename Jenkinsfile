pipeline {
    // Le pipeline peut tourner sur n'importe quelle machine Jenkins disponible
    agent any

    stages {
        // Jenkins a déjà récupéré le code du dépôt : on vérifie seulement lequel
        stage('Checkout') {
            steps {
                sh 'git log -1 --oneline'
                sh 'ls'
            }
        }
    }
}
