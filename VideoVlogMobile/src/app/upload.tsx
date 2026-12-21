import {
    View,
    Text,
    Pressable,
    StyleSheet
} from "react-native";

import * as ImagePicker from "expo-image-picker";
import { useState } from "react";

import { uploadVideos } from "../services/upload";


export default function Upload(){

    const [videos,setVideos] = useState<any[]>([]);
    const [uploading,setUploading] = useState(false);
    const [message,setMessage] = useState("");


    async function pickVideos(){

        try {

            const permission =
                await ImagePicker.requestMediaLibraryPermissionsAsync();


            if(!permission.granted){

                setMessage("Photo library access is needed to pick videos");
                return;

            }


            const result =
                await ImagePicker.launchImageLibraryAsync({

                    mediaTypes:[
                        "videos",
                        "images"
                    ],

                    allowsMultipleSelection:true,

                    quality:1,

                    // Hand over the original file instead of letting iOS
                    // transcode HEVC -> H.264 first (that's slow, and the
                    // server's ffmpeg handles HEVC fine).
                    preferredAssetRepresentationMode:
                        ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,

                    videoExportPreset:
                        ImagePicker.VideoExportPreset.Passthrough,

                    // Faster path for clips that live in iCloud
                    shouldDownloadFromNetwork:true

                });


            if(!result.canceled){

                setVideos(result.assets);

            }

        }
        catch(error){

            console.log(error);

            setMessage(`Could not open library 😭 ${String(error)}`);

        }

    }


    async function sendVideos(){

        try {

            setUploading(true);
            setMessage("Connecting to server...");


            const result =
                await uploadVideos(
                    videos,
                    ({ index, total, bytesSent, totalBytes })=>{
                        const pct = totalBytes > 0
                            ? Math.round(bytesSent / totalBytes * 100)
                            : 0;
                        const mb = (n:number) => (n / 1024 / 1024).toFixed(0);
                        setMessage(
                            `Uploading clip ${index + 1}/${total}: ${pct}% (${mb(bytesSent)}/${mb(totalBytes)} MB)`
                        );
                    }
                );


            console.log(result);


            setMessage(
                result.success
                    ? "Upload complete 🎉 Building your vlog on the server..."
                    : `Upload failed 😭 ${result.error ?? ""}`
            );


        }
        catch(error){

            console.log(error);

            setMessage(
                "Upload failed 😭"
            );

        }
        finally{

            setUploading(false);

        }

    }


    return (

        <View style={styles.container}>

            <Text style={styles.title}>
                Choose your clips 🎬
            </Text>


            <Pressable
                style={styles.button}
                onPress={pickVideos}
            >
                <Text>
                    Select Videos
                </Text>

            </Pressable>


            {
                videos.length > 0 && (

                    <Pressable
                        style={styles.button}
                        onPress={sendVideos}
                        disabled={uploading}
                    >

                        <Text>
                            {
                            uploading
                                ? "Uploading..."
                                : "Build Vlog"
                            }
                        </Text>

                    </Pressable>

                )
            }


            <Text style={styles.count}>
                {videos.length} videos selected
            </Text>


            <Text>
                {message}
            </Text>


        </View>

    );

}


const styles = StyleSheet.create({

    container:{
        flex:1,
        justifyContent:"center",
        alignItems:"center"
    },


    title:{
        fontSize:28,
        marginBottom:30
    },


    button:{
        padding:20,
        backgroundColor:"#ddd",
        borderRadius:20,
        margin:10
    },


    count:{
        marginTop:20
    }

});