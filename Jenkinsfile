pipeline {
    // Le pipeline peut tourner sur n'importe quelle machine Jenkins disponible
    agent any

    environment {
        SERVICES = 'api-gateway order-service driver-service notification-service'
        // Le tag des images = le début du hash du commit
        TAG = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()
        AWS_REGION = 'us-east-1'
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

        // Trivy cherche les vulnérabilités connues dans chaque image
        stage('Scan') {
            steps {
                sh '''
                    echec=0
                    for s in $SERVICES; do
                        docker run --rm \
                            -v /var/run/docker.sock:/var/run/docker.sock \
                            -v trivy-cache:/root/.cache \
                            aquasec/trivy:0.76.2 image --scanners vuln --table-mode detailed \
                            --severity CRITICAL --exit-code 1 --no-progress \
                            "delivery/$s:$TAG" || echec=1
                    done
                    # On scanne les 4 images avant d'arrêter, pour tout voir d'un coup
                    exit $echec
                '''
            }
        }

        // On arrive ici seulement si aucune image n'a de vulnérabilité critique
        stage('Push') {
            steps {
                // Les clés AWS viennent de Jenkins, jamais du dépôt Git
                withCredentials([file(credentialsId: 'aws_lab', variable: 'AWS_FILE')]) {
                    sh '''
                        aws="docker run --rm -v jenkins_home:/var/jenkins_home:ro \
                            -e AWS_SHARED_CREDENTIALS_FILE=$AWS_FILE -e AWS_DEFAULT_REGION=$AWS_REGION \
                            amazon/aws-cli:2.44.11"

                        # L'adresse du registre dépend du compte AWS : on la demande à AWS
                        COMPTE=$($aws sts get-caller-identity --query Account --output text)
                        REGISTRE="$COMPTE.dkr.ecr.$AWS_REGION.amazonaws.com"

                        # Mot de passe temporaire (12 h), oublié à la fin même en cas d'erreur
                        trap 'docker logout "$REGISTRE"' EXIT
                        $aws ecr get-login-password | docker login --username AWS --password-stdin "$REGISTRE"

                        for s in $SERVICES; do
                            # Crée le dépôt de l'image s'il n'existe pas encore
                            $aws ecr describe-repositories --repository-names "delivery/$s" > /dev/null \
                                || $aws ecr create-repository --repository-name "delivery/$s"
                            docker tag "delivery/$s:$TAG" "$REGISTRE/delivery/$s:$TAG"
                            docker push "$REGISTRE/delivery/$s:$TAG"
                        done
                    '''
                }
            }
        }

        // Écrit le nouveau tag dans Git : Argo CD le voit et déploie les images
        stage('Deploy') {
            steps {
                withCredentials([sshUserPrivateKey(credentialsId: 'github_ssh', keyFileVariable: 'CLE')]) {
                    sh '''
                        export GIT_SSH_COMMAND="ssh -i $CLE -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
                        DEPOT=git@github.com:OmarAbdallah25/delivery_system.git

                        # On part de la dernière version de la branche
                        git fetch "$DEPOT" devops
                        git checkout --detach FETCH_HEAD

                        sed -i "s/^  tag: .*/  tag: \\"$TAG\\"/" helm/delivery/values.yaml
                        if git diff --quiet; then
                            echo "Le tag $TAG est deja dans values.yaml"
                            exit 0
                        fi

                        git -c user.name=Jenkins -c user.email=jenkins@localhost \\
                            commit -m "Jenkins : images $TAG" helm/delivery/values.yaml
                        git push "$DEPOT" HEAD:devops
                    '''
                }
            }
        }
    }
}
