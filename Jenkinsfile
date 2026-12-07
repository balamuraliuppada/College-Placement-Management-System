pipeline {
    agent { label 'docker-linux' }
    options {
        skipDefaultCheckout()
        disableConcurrentBuilds()
        timestamps()
    }
    parameters {
        booleanParam(name: 'DEPLOY_MINIKUBE', defaultValue: false, description: 'Load local images and deploy to a configured Minikube profile.')
        string(name: 'MINIKUBE_PROFILE', defaultValue: 'minikube', description: 'Profile visible to the Jenkins agent.')
        string(name: 'EMAIL_RECIPIENTS', defaultValue: '', description: 'Email Extension recipients, separated by commas.')
    }
    stages {
        stage('GitHub checkout') { steps { checkout scm } }
        stage('Code linting') { steps { sh 'bash scripts/ci.sh lint' } }
        stage('Automated tests') { steps { sh 'bash scripts/ci.sh test' } }
        stage('Application build') { steps { sh 'bash scripts/ci.sh build' } }
        stage('Docker image build') { steps { sh 'bash scripts/ci.sh images' } }
        stage('Kubernetes deployment') {
            when { expression { params.DEPLOY_MINIKUBE } }
            steps { sh 'bash scripts/ci.sh deploy' }
        }
        stage('Deployment health verification') {
            when { expression { params.DEPLOY_MINIKUBE } }
            steps { sh 'bash scripts/kubernetes.sh verify' }
        }
    }
    post {
        success { script { notifyBuild('SUCCESS') } }
        failure { script { notifyBuild('FAILURE') } }
        cleanup {
            script {
                if (fileExists('scripts/ci.sh')) {
                    sh(returnStatus: true, script: 'bash scripts/ci.sh stop')
                }
            }
        }
    }
}

def notifyBuild(String status) {
    def to = params.EMAIL_RECIPIENTS?.trim()
    if (to) {
        emailext(
            to: to,
            subject: "College Placement Management System | ${env.JOB_NAME} #${env.BUILD_NUMBER} | ${status}",
            body: """Project: College Placement Management System
Job: ${env.JOB_NAME}
Build number: ${env.BUILD_NUMBER}
Status: ${status}
Build URL: ${env.BUILD_URL}
"""
        )
    }
}
